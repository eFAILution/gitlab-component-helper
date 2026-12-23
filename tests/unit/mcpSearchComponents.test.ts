// @mocha
/**
 * `search_components` over a fake catalog and a temporary workspace: result shape, sanitizing, paging, the
 * already-included flag, source errors, blocked hosts, and argument validation.
 */

import * as assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CatalogService, CatalogSnapshot } from '../../src/mcp/catalog';
import type { CatalogEntry } from '../../src/mcp/catalogDiscovery';
import { createMcpWorkspace } from '../../src/mcp/adapters/workspace';
import { McpServer, ToolError } from '../../src/mcp/server';
import type { ToolContext } from '../../src/mcp/tools/context';
import { createSearchComponentsTool } from '../../src/mcp/tools/searchComponents';
import { connectFakeClient } from './support/mcpClient';

const BIDI = String.fromCharCode(0x202e);
const LISTED_AT = Date.UTC(2026, 11, 9, 15, 0, 0);

function entry(name: string, extra: Partial<CatalogEntry> = {}): CatalogEntry {
  return {
    name,
    description: `${name} description`,
    inputNames: ['stage'],
    source: 'Shared',
    sourcePath: 'group/proj',
    gitlabInstance: 'gitlab.com',
    latestStable: '1.0.0',
    ...extra,
  };
}

function snapshot(entries: CatalogEntry[], extra: Partial<CatalogSnapshot> = {}): CatalogSnapshot {
  return { entries, fetchedAt: LISTED_AT, failures: [], blockedHosts: [], sources: 1, truncated: false, ...extra };
}

function fakeCatalog(current: CatalogSnapshot): CatalogService & { refreshes: boolean[] } {
  const refreshes: boolean[] = [];
  return {
    refreshes,
    load: async (options) => {
      refreshes.push(options?.refresh === true);
      return current;
    },
    find: async () => undefined,
    tagPatternFor: () => undefined,
  };
}

suite('search_components', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'gch-search-')));
  const ciFile = join(root, '.gitlab-ci.yml');
  const repo = { remoteContext: async () => ({ gitlabInstance: 'gitlab.com', projectPath: 'group/app' }), nonGitLabRemote: async () => null };
  const noRepo = { remoteContext: async () => ({}), nonGitLabRemote: async () => null };

  const contextFor = (repoContext: ToolContext['repoContext'] = noRepo): ToolContext => ({
    workspace: createMcpWorkspace([root]),
    repoContext,
    isHostAllowed: () => true,
    services: { fetchComponent: async () => null, fetchVersions: async () => [] },
  });

  setup(() => writeFileSync(ciFile, 'stages: [build]\n'));
  suiteTeardown(() => rmSync(root, { recursive: true, force: true }));

  test('returns the documented shape for one hit', async () => {
    const catalog = fakeCatalog(snapshot([entry('full-pipeline', { description: 'Runs validate.', inputNames: ['version', 'root_dir'], sourcePath: 'components/opentofu', source: 'OpenTofu Components', latestStable: '2.0.0' }), entry('other')]));
    const output = await createSearchComponentsTool(contextFor(), catalog).run({ query: 'OpenTofu' });

    assert.deepStrictEqual(output.data, {
      results: [
        {
          name: 'full-pipeline',
          path: 'gitlab.com/components/opentofu/full-pipeline',
          latestStable: '2.0.0',
          description: 'Runs validate.',
          inputs: ['version', 'root_dir'],
          source: 'OpenTofu Components',
          matchedTerms: ['opentofu'],
          alreadyIncluded: false,
        },
      ],
      total: 1,
      offset: 0,
      catalog: { components: 2, sources: 1, listedAt: '2026-12-09T15:00:00.000Z' },
    });
    assert.equal(output.summary, '1 component(s) match; showing 1 starting at 0.');
  });

  test('strips control and bidi characters, keeps the first description line, and drops a leading heading marker', async () => {
    const catalog = fakeCatalog(snapshot([entry('bu\u0007ild' + BIDI, { description: '\n## Builds\u0007 images\nSecond line', source: 'Sh' + BIDI + 'ared' })]));
    const [result] = (await createSearchComponentsTool(contextFor(), catalog).run({})).data.results as Array<Record<string, unknown>>;

    assert.equal(result.name, 'build');
    assert.equal(result.description, 'Builds images');
    assert.equal(result.source, 'Shared');
    assert.equal(result.path, 'gitlab.com/group/proj/build');
  });

  test('leaves out latestStable and matchedTerms when there is none', async () => {
    const catalog = fakeCatalog(snapshot([entry('build', { latestStable: undefined })]));
    const [result] = (await createSearchComponentsTool(contextFor(), catalog).run({})).data.results as Array<Record<string, unknown>>;

    assert.equal('latestStable' in result, false);
    assert.equal('matchedTerms' in result, false);
  });

  test('pages: default 20, limit capped at 50, and offset lines up with nextOffset', async () => {
    const entries = Array.from({ length: 70 }, (_, index) => entry(`c${String(index).padStart(2, '0')}`));
    const tool = createSearchComponentsTool(contextFor(), fakeCatalog(snapshot(entries)));

    const first = (await tool.run({})).data;
    assert.equal((first.results as unknown[]).length, 20);
    assert.equal(first.nextOffset, 20);
    assert.equal(first.total, 70);

    const big = (await tool.run({ limit: 500 })).data;
    assert.equal((big.results as unknown[]).length, 50);
    assert.equal(big.nextOffset, 50);

    const last = (await tool.run({ limit: 50, offset: big.nextOffset })).data;
    assert.equal((last.results as unknown[]).length, 20);
    assert.equal('nextOffset' in last, false);
    assert.equal(last.offset, 50);
  });

  test('flags a component included in the CI file, also through $CI_SERVER_FQDN', async () => {
    writeFileSync(ciFile, [
      'include:',
      '  - component: gitlab.com/group/proj/build@1.0.0',
      '  - component: $CI_SERVER_FQDN/group/proj/lint@2.0.0',
      '',
    ].join('\n'));
    const catalog = fakeCatalog(snapshot([entry('build'), entry('lint'), entry('deploy')]));
    const results = (await createSearchComponentsTool(contextFor(repo), catalog).run({})).data.results as Array<Record<string, unknown>>;

    const byName = Object.fromEntries(results.map((result) => [result.name, result]));
    assert.deepStrictEqual(byName.build.includedAt, [{ file: ciFile, line: 1, version: '1.0.0' }]);
    assert.deepStrictEqual(byName.lint.includedAt, [{ file: ciFile, line: 2, version: '2.0.0' }]);
    assert.equal(byName.build.alreadyIncluded, true);
    assert.equal(byName.deploy.alreadyIncluded, false);
    assert.equal('includedAt' in byName.deploy, false);
  });

  test('reports source errors with a reason and a hint, and blocked hosts with their hint', async () => {
    const catalog = fakeCatalog(snapshot([entry('build')], {
      failures: [{ source: 'Private', host: 'gitlab.com', kind: 'auth', statusCode: 401 }, { source: 'Gone', host: 'gitlab.com', kind: 'not-found', statusCode: 404 }],
      blockedHosts: ['evil.example'],
    }));
    const { data, summary } = await createSearchComponentsTool(contextFor(), catalog).run({});
    const info = data.catalog as Record<string, unknown>;
    const errors = info.sourceErrors as Array<Record<string, unknown>>;

    assert.deepStrictEqual(errors.map((error) => [error.source, error.reason, error.statusCode]), [['Private', 'auth', 401], ['Gone', 'not-found', 404]]);
    assert.match(String(errors[0].hint), /token/);
    assert.match(String(errors[1].hint), /404/);
    assert.deepStrictEqual(info.blockedHosts, ['evil.example']);
    assert.match(String(info.blockedHostsHint), /USER settings/);
    assert.match(String(summary), /2 source\(s\) could not be listed/);
    assert.match(String(summary), /1 host\(s\) were not contacted/);
  });

  test('a partly read group carries its counts and does not claim the whole source failed', async () => {
    const catalog = fakeCatalog(snapshot([entry('build')], {
      failures: [{ source: 'Group', host: 'gitlab.com', kind: 'rate-limit', statusCode: 429, partial: true, failedProjects: 3, totalProjects: 120 }],
    }));
    const { data, summary } = await createSearchComponentsTool(contextFor(), catalog).run({});
    const errors = (data.catalog as Record<string, unknown>).sourceErrors as Array<Record<string, unknown>>;

    assert.equal(errors[0].failedProjects, 3);
    assert.equal(errors[0].totalProjects, 120);
    assert.match(String(errors[0].hint), /^3 of 120 projects in this group could not be read, so some components may be missing\. /);
    assert.match(String(summary), /1 source\(s\) could not be listed in full/);
    assert.ok(!JSON.stringify(data).includes('SECRET-RESPONSE-BODY'));
  });

  test('refresh reaches the catalog', async () => {
    const catalog = fakeCatalog(snapshot([entry('build')]));
    const tool = createSearchComponentsTool(contextFor(), catalog);
    await tool.run({});
    await tool.run({ refresh: true });
    assert.deepStrictEqual(catalog.refreshes, [false, true]);
  });

  test('a query over 200 characters is a ToolError', async () => {
    const tool = createSearchComponentsTool(contextFor(), fakeCatalog(snapshot([])));
    await assert.rejects(tool.run({ query: 'x'.repeat(201) }), (error: unknown) => error instanceof ToolError && /too long/.test(error.message));
  });

  test('summaries for an empty catalog and for a query with no match', async () => {
    const empty = await createSearchComponentsTool(contextFor(), fakeCatalog(snapshot([], { sources: 0 }))).run({});
    assert.equal(empty.summary, 'No components are listed. Check gitlabComponentHelper.componentSources.');

    const none = await createSearchComponentsTool(contextFor(), fakeCatalog(snapshot([entry('build')]))).run({ query: 'zzz' });
    assert.equal(none.summary, 'No components match. Try fewer or different words, or omit query to list all 1 component(s).');
  });

  test('through the server, a string limit is an invalid-arguments error', async () => {
    const tool = createSearchComponentsTool(contextFor(), fakeCatalog(snapshot([entry('build')])));
    const client = connectFakeClient(new McpServer({ info: { name: 't', version: '1' }, tools: [tool] }));
    await client.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'c', version: '1' } });
    client.notify('notifications/initialized');
    const response = await client.request('tools/call', { name: 'search_components', arguments: { limit: '5' } });
    const result = response.result as { isError?: boolean; content: Array<{ text: string }> };

    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /Invalid arguments for search_components/);
    await client.close();
  });
});

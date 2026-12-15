// @mocha
/**
 * `draft_component_include` over fake component services, a fake catalog, and a temporary workspace: version choice,
 * argument checks, the output shape, the already-included flag, and a round trip through `validate_ci_file`.
 */

import * as assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CatalogService } from '../../src/mcp/catalog';
import type { CatalogEntry } from '../../src/mcp/catalogDiscovery';
import { createMcpWorkspace } from '../../src/mcp/adapters/workspace';
import { ToolError } from '../../src/mcp/server';
import { createTools } from '../../src/mcp/tools';
import type { ToolContext } from '../../src/mcp/tools/context';
import { createDraftComponentIncludeTool } from '../../src/mcp/tools/draftComponentInclude';
import type { ComponentServices } from '../../src/mcp/tools/getComponentSpec';

interface Calls {
  fetched: string[];
  versionLookups: number;
  finds: number;
}

function fakeServices(versions: string[], calls: Calls): ComponentServices {
  return {
    fetchComponent: async (ref) => {
      calls.fetched.push(ref.url);
      if (ref.name === 'missing') return null;
      return {
        name: ref.name,
        description: 'Deploys',
        parameters: [
          { name: 'environment', description: 'Where to deploy\u0007', required: true, type: 'string', options: ['dev', 'prod'] },
          { name: 'stage', description: 'The stage', required: false, type: 'string', default: 'deploy' },
        ],
      };
    },
    fetchVersions: async () => {
      calls.versionLookups += 1;
      return versions;
    },
  };
}

function fakeCatalog(options: { entry?: Partial<CatalogEntry>; tagPattern?: string } = {}, calls?: Calls): CatalogService {
  const entry: CatalogEntry | undefined = options.entry
    ? { name: 'deploy', description: '', inputNames: [], source: 'Shared', sourcePath: 'group/proj', gitlabInstance: 'gitlab.com', ...options.entry }
    : undefined;
  return {
    load: async () => {
      throw new Error('draft_component_include must not list the catalog');
    },
    find: async () => {
      if (calls) calls.finds += 1;
      return entry;
    },
    tagPatternFor: () => options.tagPattern,
  };
}

suite('draft_component_include', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'gch-draft-')));
  const ciFile = join(root, '.gitlab-ci.yml');
  const noRepo = { remoteContext: async () => ({}), nonGitLabRemote: async () => null };
  const sameHost = { remoteContext: async () => ({ gitlabInstance: 'gitlab.com', projectPath: 'group/app' }), nonGitLabRemote: async () => null };
  let calls: Calls;

  const contextFor = (
    versions: string[] = ['main', '1.0.0', '1.4.0', '2.0.0-rc.1'],
    extra: Partial<ToolContext> = {}
  ): ToolContext => ({
    workspace: createMcpWorkspace([root]),
    repoContext: noRepo,
    isHostAllowed: (host) => host !== 'evil.example',
    services: fakeServices(versions, calls),
    ...extra,
  });

  setup(() => {
    calls = { fetched: [], versionLookups: 0, finds: 0 };
    writeFileSync(ciFile, 'stages: [build]\n');
  });
  suiteTeardown(() => rmSync(root, { recursive: true, force: true }));

  test('pins the latest stable version from the version list and reads the spec at it', async () => {
    const output = await createDraftComponentIncludeTool(contextFor(), fakeCatalog()).run({ component: 'gitlab.com/group/proj/deploy' });

    assert.deepStrictEqual(calls.fetched, ['https://gitlab.com/group/proj/deploy@1.4.0']);
    assert.equal(output.data?.version, '1.4.0');
    assert.equal(output.data?.versionSource, 'latest-stable');
  });

  test('a newer tag from the version fetch wins over the catalog latestStable', async () => {
    const catalog = fakeCatalog({ entry: { latestStable: '1.2.0' } }, calls);
    const output = await createDraftComponentIncludeTool(contextFor(), catalog).run({ component: 'gitlab.com/group/proj/deploy' });

    assert.equal(output.data?.version, '1.4.0');
    assert.equal(calls.versionLookups, 1);
  });

  test("falls back to the catalog entry's latestStable when the version fetch fails", async () => {
    const context = contextFor();
    context.services.fetchVersions = async () => {
      throw new Error('offline');
    };
    const output = await createDraftComponentIncludeTool(context, fakeCatalog({ entry: { latestStable: '1.2.0' } }, calls)).run({ component: 'gitlab.com/group/proj/deploy' });

    assert.equal(output.data?.version, '1.2.0');
  });

  test('a version fetch failure with nothing in the catalog is the fetch error', async () => {
    const context = contextFor();
    context.services.fetchVersions = async () => {
      throw new Error('offline');
    };
    await assert.rejects(createDraftComponentIncludeTool(context, fakeCatalog()).run({ component: 'gitlab.com/group/proj/deploy' }), /offline/);
  });

  test('a trailing @ with no version is not a requested version', async () => {
    const output = await createDraftComponentIncludeTool(contextFor(), fakeCatalog()).run({ component: 'gitlab.com/group/proj/deploy@' });

    assert.deepStrictEqual([output.data?.version, output.data?.versionSource], ['1.4.0', 'latest-stable']);
  });

  test('a tagPattern picks the full tag out of mixed tags', async () => {
    const versions = ['main', 'deploy-1.9.0', 'deploy-1.10.0', 'build-3.0.0', '5.0.0'];
    const output = await createDraftComponentIncludeTool(contextFor(versions), fakeCatalog({ tagPattern: '{name}-{version}' })).run({ component: 'gitlab.com/group/proj/deploy' });

    assert.equal(output.data?.version, 'deploy-1.10.0');
    assert.equal(output.data?.reference, 'gitlab.com/group/proj/deploy@deploy-1.10.0');
  });

  test('version and @version are used as the pin, version first', async () => {
    const tool = createDraftComponentIncludeTool(contextFor(), fakeCatalog());
    const inline = await tool.run({ component: 'gitlab.com/group/proj/deploy@1.0.0' });
    const explicit = await tool.run({ component: 'gitlab.com/group/proj/deploy@1.0.0', version: '1.4.0' });

    assert.deepStrictEqual([inline.data?.version, inline.data?.versionSource], ['1.0.0', 'requested']);
    assert.deepStrictEqual([explicit.data?.version, explicit.data?.versionSource], ['1.4.0', 'requested']);
    assert.equal(calls.versionLookups, 0);
  });

  test('no stable version is a tool error that names no refs and points to list_component_versions', async () => {
    const tool = createDraftComponentIncludeTool(contextFor(['main', '2.0.0-rc.1']), fakeCatalog());

    await assert.rejects(tool.run({ component: 'gitlab.com/group/proj/deploy' }), (error: unknown) => {
      assert.ok(error instanceof ToolError);
      assert.match(error.message, /No stable version \(an X\.Y\.Z tag\) was found for https:\/\/gitlab\.com\/group\/proj\/deploy\./);
      assert.ok(!/main|rc\.1|Available/.test(error.message.replace(/list_component_versions/, '')));
      assert.match(error.message, /list_component_versions/);
      return true;
    });
    assert.deepStrictEqual(calls.fetched, []);
  });

  test('a blocked host is a tool error and nothing is fetched', async () => {
    const tool = createDraftComponentIncludeTool(contextFor(), fakeCatalog({ entry: { latestStable: '1.0.0' } }, calls));

    await assert.rejects(tool.run({ component: 'evil.example/group/proj/deploy@1.0.0' }), ToolError);
    assert.deepStrictEqual([calls.fetched.length, calls.versionLookups, calls.finds], [0, 0, 0]);
  });

  test('a missing component, an unknown input and a value outside options are tool errors', async () => {
    const tool = createDraftComponentIncludeTool(contextFor(), fakeCatalog());

    await assert.rejects(tool.run({ component: 'gitlab.com/group/proj/missing@1.0.0' }), /No component found at https:\/\/gitlab\.com\/group\/proj\/missing@1\.0\.0/);
    await assert.rejects(tool.run({ component: 'gitlab.com/group/proj/deploy@1.0.0', inputs: { nope: 'x' } }), /Unknown input\(s\): nope/);
    await assert.rejects(tool.run({ component: 'gitlab.com/group/proj/deploy@1.0.0', inputs: { environment: 'staging' } }), /must be one of: dev, prod/);
  });

  test('returns the documented shape for a spec with one required and one optional input', async () => {
    const output = await createDraftComponentIncludeTool(contextFor(), fakeCatalog()).run({ component: 'gitlab.com/group/proj/deploy' });

    assert.deepStrictEqual(output.data, {
      component: 'gitlab.com/group/proj/deploy',
      version: '1.4.0',
      versionSource: 'latest-stable',
      reference: 'gitlab.com/group/proj/deploy@1.4.0',
      yaml: 'include:\n  - component: gitlab.com/group/proj/deploy@1.4.0\n    inputs:\n      environment: "TODO: set value"\n',
      entry: '  - component: gitlab.com/group/proj/deploy@1.4.0\n    inputs:\n      environment: "TODO: set value"',
      inputs: [
        { name: 'environment', type: 'string', required: true, value: 'TODO: set value', source: 'placeholder', description: 'Where to deploy', options: ['dev', 'prod'] },
      ],
      placeholders: ['environment'],
      omittedOptionalInputs: ['stage'],
      alreadyIncluded: false,
    });
    assert.equal(output.summary, 'Draft include for deploy@1.4.0: 1 input(s) written, 1 placeholder(s) to fill.');
  });

  test('provided inputs fill required ones, and includeOptionalInputs writes defaults', async () => {
    const output = await createDraftComponentIncludeTool(contextFor(), fakeCatalog()).run({
      component: 'gitlab.com/group/proj/deploy',
      inputs: { environment: 'prod' },
      includeOptionalInputs: true,
    });

    assert.equal(output.data?.entry, '  - component: gitlab.com/group/proj/deploy@1.4.0\n    inputs:\n      environment: "prod"\n      stage: "deploy"');
    assert.deepStrictEqual(output.data?.placeholders, []);
    assert.deepStrictEqual(output.data?.omittedOptionalInputs, []);
  });

  test('a default longer than the text cap is not copied: a placeholder and a warning instead', async () => {
    const context = contextFor();
    const long = 'x'.repeat(2500);
    context.services.fetchComponent = async (ref) => ({
      name: ref.name,
      description: '',
      parameters: [{ name: 'script', description: '', required: true, type: 'string', default: long }],
    });
    const output = await createDraftComponentIncludeTool(context, fakeCatalog()).run({ component: 'gitlab.com/group/proj/deploy@1.0.0' });

    assert.ok(!String(output.data?.entry).includes('xxx'));
    assert.ok(!String(output.data?.entry).includes('…'));
    assert.match(String(output.data?.entry), /script: "TODO: set value"/);
    assert.deepStrictEqual(output.data?.placeholders, ['script']);
    assert.match(String((output.data?.warnings as string[])[0]), /script.*too long/);
  });

  test('on the repository host the reference uses $CI_SERVER_FQDN and component keeps the literal host', async () => {
    const output = await createDraftComponentIncludeTool(contextFor(undefined, { repoContext: sameHost }), fakeCatalog()).run({ component: 'gitlab.com/group/proj/deploy' });

    assert.equal(output.data?.reference, '$CI_SERVER_FQDN/group/proj/deploy@1.4.0');
    assert.equal(output.data?.component, 'gitlab.com/group/proj/deploy');
    assert.match(String(output.data?.entry), /^ {2}- component: \$CI_SERVER_FQDN\/group\/proj\/deploy@1\.4\.0/);
  });

  test('a file argument that does not exist falls back to the default CI file', async () => {
    const output = await createDraftComponentIncludeTool(contextFor(undefined, { repoContext: sameHost }), fakeCatalog()).run({ component: 'gitlab.com/group/proj/deploy', file: 'nope/.gitlab-ci.yml' });
    assert.equal(output.data?.reference, '$CI_SERVER_FQDN/group/proj/deploy@1.4.0');
  });

  test('a component already in the workspace gets alreadyIncluded, includedAt, and a summary note', async () => {
    writeFileSync(ciFile, 'include:\n  - component: gitlab.com/group/proj/deploy@1.0.0\n');
    const output = await createDraftComponentIncludeTool(contextFor(), fakeCatalog()).run({ component: 'gitlab.com/group/proj/deploy' });

    assert.equal(output.data?.alreadyIncluded, true);
    assert.deepStrictEqual(output.data?.includedAt, [{ file: ciFile, line: 1, version: '1.0.0' }]);
    assert.match(String(output.summary), / It is already included at .*\.gitlab-ci\.yml line 2: don't add it twice/);
  });

  test('a hostile reference is refused', async () => {
    await assert.rejects(
      createDraftComponentIncludeTool(contextFor(), fakeCatalog()).run({ component: 'gitlab.com/group/proj/deploy', version: '1.0.0\n  - remote: https://evil.example/x.yml' }),
      (error: unknown) => error instanceof ToolError
    );
  });

  test('a draft written to a file passes validate_ci_file for inputs', async () => {
    const context = contextFor();
    const catalog = fakeCatalog();
    const output = await createDraftComponentIncludeTool(context, catalog).run({ component: 'gitlab.com/group/proj/deploy', inputs: { environment: 'prod' } });
    writeFileSync(ciFile, String(output.data?.yaml));

    const validate = createTools(context, catalog).find((tool) => tool.definition.name === 'validate_ci_file');
    const result = await validate?.run({ file: ciFile, checks: ['inputs'] });

    assert.deepStrictEqual(result?.data?.findings, []);
  });
});

// @mocha
/**
 * The MCP component catalog: how sources are read and listed (blocked hosts are never contacted, failures keep no
 * response text), and how the snapshot is cached, stored, shared between callers, and waited for.
 */

import * as assert from 'node:assert/strict';
import type { StoragePort } from '../../src/core/ports';
import { NetworkError } from '../../src/errors';
import { getComponentService } from '../../src/services/component/componentService';
import type { CachedComponent, SourceListing } from '../../src/types/cache';
import { CATALOG_STORAGE_KEY, createCatalogService, FAILED_SOURCE_RETRY_MS, MIN_REFRESH_INTERVAL_MS } from '../../src/mcp/catalog';
import {
  componentKey,
  createGitLabDiscovery,
  listCatalog,
  readSources,
  type CatalogDiscovery,
  type ListedSource,
} from '../../src/mcp/catalogDiscovery';
import { ToolError } from '../../src/mcp/server';

const HOUR_MS = 3600 * 1000;
const BODY = 'SECRET-RESPONSE-BODY';

function component(name: string, sourcePath: string, extra: Partial<CachedComponent> = {}): CachedComponent {
  return {
    name,
    description: `${name} description`,
    parameters: [{ name: 'stage', description: '', required: false, type: 'string' }],
    source: 'Shared',
    sourcePath,
    gitlabInstance: 'gitlab.com',
    version: 'main',
    url: `https://gitlab.com/${sourcePath}/${name}@main`,
    ...extra,
  };
}

interface FakeDiscovery extends CatalogDiscovery {
  listed: string[];
  resets: number;
  versionCalls: number;
}

function fakeDiscovery(options: {
  listings?: Record<string, CachedComponent[] | SourceListing | Error>;
  versions?: Record<string, string[]>;
  delayMs?: number;
} = {}): FakeDiscovery {
  const fake: FakeDiscovery = {
    listed: [],
    resets: 0,
    versionCalls: 0,
    reset: () => {
      fake.resets++;
    },
    listSource: async (source) => {
      fake.listed.push(source.path);
      if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
      const listing = options.listings?.[source.path] ?? [];
      if (listing instanceof Error) throw listing;
      return Array.isArray(listing) ? { components: listing } : listing;
    },
    versions: async (item) => {
      fake.versionCalls++;
      return options.versions?.[`${item.sourcePath}/${item.name}`] ?? options.versions?.[item.sourcePath] ?? [];
    },
  };
  return fake;
}

function memoryStorage(): StoragePort & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async <T>(key: string) => structuredClone(data.get(key)) as T | undefined,
    update: async (key, value) => {
      data.set(key, value);
    },
  };
}

const SOURCES = [
  { name: 'A', path: 'g/a', gitlabInstance: 'gitlab.com' },
  { name: 'B', path: 'g/b', gitlabInstance: 'blocked.example' },
];

suite('MCP catalog discovery', () => {
  test('readSources drops entries without a path and fills in name, host, and type', () => {
    const sources = readSources([
      { name: 'No path' },
      'nope',
      null,
      { path: 'g/p' },
      { path: 'g/q', name: 'Q', type: 'group', gitlabInstance: 'GitLab.Example:443', tagPattern: '{name}-{version}' },
      { path: 'g/r', type: 'weird', tagPattern: '' },
    ]);
    assert.deepStrictEqual(sources, [
      { name: 'g/p', host: 'gitlab.com', path: 'g/p', type: 'project' },
      { name: 'Q', host: 'gitlab.example', path: 'g/q', type: 'group', tagPattern: '{name}-{version}' },
      { name: 'g/r', host: 'gitlab.com', path: 'g/r', type: 'project' },
    ]);
    assert.deepStrictEqual(readSources('not a list'), []);
  });

  test('componentKey ignores the port and the case', () => {
    assert.equal(componentKey({ gitlabInstance: 'GitLab.com:8443', sourcePath: 'G/P', name: 'Deploy' }), 'gitlab.com/g/p/deploy');
  });

  test('versions give latestStable, ignoring branches and pre-releases; no stable version leaves it out', async () => {
    const discovery = fakeDiscovery({
      listings: { 'g/a': [component('build', 'g/a'), component('lint', 'g/other')] },
      versions: { 'g/a': ['main', '1.0.0', '1.2.0', '2.0.0-rc.1'], 'g/other': ['main', '2.0.0-rc.1'] },
    });
    const { entries } = await listCatalog(readSources([{ path: 'g/a' }]), discovery, 5);
    assert.equal(entries.find((entry) => entry.name === 'build')?.latestStable, '1.2.0');
    assert.equal('latestStable' in (entries.find((entry) => entry.name === 'lint') ?? {}), false);
  });

  test('a tagPattern source gets the full tag, also for a group source', async () => {
    const discovery = fakeDiscovery({
      listings: { 'g/mono': [component('deploy', 'g/mono')], 'g/grp': [component('deploy', 'g/grp/inner')] },
      versions: { 'g/mono': ['main', 'deploy-1.9.0', 'deploy-1.10.0'], 'g/grp/inner': ['main', 'deploy-2.0.0'] },
    });
    const sources: ListedSource[] = [
      { name: 'Mono', host: 'gitlab.com', path: 'g/mono', type: 'project', tagPattern: '{name}-{version}' },
      { name: 'Grp', host: 'gitlab.com', path: 'g/grp', type: 'group', tagPattern: '{name}-{version}' },
    ];
    const { entries } = await listCatalog(sources, discovery, 5);
    assert.deepStrictEqual(entries.map((entry) => entry.latestStable), ['deploy-2.0.0', 'deploy-1.10.0']);
    assert.ok(entries.every((entry) => entry.tagPattern === '{name}-{version}'));
  });

  test('duplicates appear once and entries are in componentKey order', async () => {
    const discovery = fakeDiscovery({
      listings: {
        'g/grp': [component('zeta', 'g/grp/p'), component('alpha', 'g/grp/p')],
        'g/grp/p': [component('alpha', 'g/grp/p')],
      },
    });
    const sources = readSources([{ path: 'g/grp', type: 'group' }, { path: 'g/grp/p' }]);
    const { entries } = await listCatalog(sources, discovery, 5);
    assert.deepStrictEqual(entries.map((entry) => entry.name), ['alpha', 'zeta']);
  });

  test('a failing source is reported by kind with no response text, and the others still list', async () => {
    const discovery = fakeDiscovery({
      listings: {
        'g/ok': [component('build', 'g/ok')],
        'g/auth': new NetworkError(`HTTP 401: ${BODY}`, { statusCode: 401 }),
        'g/gone': new NetworkError(`HTTP 404: ${BODY}`, { statusCode: 404 }),
      },
    });
    const result = await listCatalog(readSources([{ path: 'g/ok' }, { path: 'g/auth' }, { path: 'g/gone' }]), discovery, 5);
    assert.deepStrictEqual(result.entries.map((entry) => entry.name), ['build']);
    assert.deepStrictEqual(result.failures, [
      { source: 'g/auth', host: 'gitlab.com', kind: 'auth', statusCode: 401 },
      { source: 'g/gone', host: 'gitlab.com', kind: 'not-found', statusCode: 404 },
    ]);
    assert.ok(!JSON.stringify(result).includes(BODY));
  });

  test('a partly read group keeps its components and is also reported, with counts and no response text', async () => {
    const discovery = fakeDiscovery({
      listings: {
        'g/grp': {
          components: [component('build', 'g/grp/p')],
          incomplete: { error: new NetworkError(`HTTP 429: ${BODY}`, { statusCode: 429 }), failedProjects: 3, totalProjects: 120 },
        },
      },
    });
    const result = await listCatalog(readSources([{ path: 'g/grp', type: 'group', name: 'Grp' }]), discovery, 5);
    assert.deepStrictEqual(result.entries.map((entry) => entry.name), ['build']);
    assert.equal(result.failures.length, 1);
    assert.equal(result.failures[0].source, 'Grp');
    assert.equal(result.failures[0].partial, true);
    assert.equal(result.failures[0].failedProjects, 3);
    assert.equal(result.failures[0].totalProjects, 120);
    assert.ok(!JSON.stringify(result).includes(BODY));
  });

  test('lists a project source through the real discovery with latestStable', async () => {
    const service = getComponentService();
    const originals = {
      catalog: service.fetchCatalogData,
      tags: service.fetchProjectTags,
      branch: service.fetchProjectDefaultBranch,
    };
    service.fetchCatalogData = (async () => ({
      components: [{ name: 'build', description: 'Builds', variables: [{ name: 'stage', required: false }] }],
    })) as unknown as typeof service.fetchCatalogData;
    service.fetchProjectTags = (async () => [{ name: '1.0.0' }, { name: '1.3.0' }, { name: '2.0.0-rc.1' }]) as unknown as typeof service.fetchProjectTags;
    service.fetchProjectDefaultBranch = (async () => 'main') as unknown as typeof service.fetchProjectDefaultBranch;
    try {
      const { entries, failures } = await listCatalog(readSources([{ path: 'g/p', name: 'P' }]), createGitLabDiscovery(), 5);
      assert.deepStrictEqual(failures, []);
      assert.deepStrictEqual(entries, [
        { name: 'build', description: 'Builds', inputNames: ['stage'], source: 'P', sourcePath: 'g/p', gitlabInstance: 'gitlab.com', latestStable: '1.3.0' },
      ]);
    } finally {
      service.fetchCatalogData = originals.catalog;
      service.fetchProjectTags = originals.tags;
      service.fetchProjectDefaultBranch = originals.branch;
    }
  });
});

suite('MCP catalog snapshot', () => {
  let clock = 1_000_000;
  const now = () => clock;
  const service = (discovery: CatalogDiscovery, extra: Partial<Parameters<typeof createCatalogService>[0]> = {}) =>
    createCatalogService({
      isHostAllowed: (host) => host !== 'blocked.example',
      discovery,
      storage: memoryStorage(),
      sources: () => SOURCES,
      cacheTimeMs: () => HOUR_MS,
      now,
      ...extra,
    });
  const listings = { 'g/a': [component('build', 'g/a')] };

  setup(() => {
    clock = 1_000_000;
  });

  test('lists only allowed sources and reports the blocked hosts', async () => {
    const discovery = fakeDiscovery({ listings });
    const snapshot = await service(discovery).load();
    assert.deepStrictEqual(discovery.listed, ['g/a']);
    assert.deepStrictEqual(snapshot.blockedHosts, ['blocked.example']);
    assert.equal(snapshot.sources, 1);
    assert.equal(snapshot.entries.length, 1);
  });

  test('zero allowed sources gives an empty snapshot and leaves discovery alone', async () => {
    const discovery = fakeDiscovery({ listings });
    const snapshot = await service(discovery, { isHostAllowed: () => false }).load();
    assert.deepStrictEqual(discovery.listed, []);
    assert.equal(discovery.resets, 0);
    assert.deepStrictEqual([snapshot.entries.length, snapshot.sources, snapshot.blockedHosts.length], [0, 0, 2]);
  });

  test('a second load inside cacheTime does not list; one after cacheTime does', async () => {
    const discovery = fakeDiscovery({ listings });
    const catalog = service(discovery);
    await catalog.load();
    clock += HOUR_MS - 1;
    await catalog.load();
    assert.equal(discovery.listed.length, 1);
    clock += 2;
    await catalog.load();
    assert.equal(discovery.listed.length, 2);
  });

  test('changed sources list again', async () => {
    const discovery = fakeDiscovery({ listings });
    let sources: unknown = SOURCES;
    const catalog = service(discovery, { sources: () => sources });
    await catalog.load();
    sources = [...SOURCES, { path: 'g/c' }];
    await catalog.load();
    assert.deepStrictEqual(discovery.listed, ['g/a', 'g/a', 'g/c']);
  });

  test('a new service on the same storage reuses the stored snapshot', async () => {
    const storage = memoryStorage();
    await service(fakeDiscovery({ listings }), { storage }).load();
    assert.ok(storage.data.has(CATALOG_STORAGE_KEY));
    const discovery = fakeDiscovery({ listings });
    const snapshot = await service(discovery, { storage }).load();
    assert.deepStrictEqual(discovery.listed, []);
    assert.equal(snapshot.entries.length, 1);
  });

  test('a snapshot with a failed source is not stored, is reused for under five minutes, and is listed again after', async () => {
    const storage = memoryStorage();
    const discovery = fakeDiscovery({ listings: { 'g/a': new NetworkError('HTTP 500', { statusCode: 500 }) } });
    const catalog = service(discovery, { storage });
    const first = await catalog.load();
    assert.equal(first.failures.length, 1);
    assert.equal(storage.data.has(CATALOG_STORAGE_KEY), false);
    clock += FAILED_SOURCE_RETRY_MS - 1;
    await catalog.load();
    assert.equal(discovery.listed.length, 1);
    clock += 2;
    await catalog.load();
    assert.equal(discovery.listed.length, 2);
  });

  test('a failed re-list keeps the earlier entries for the failed source and still reports the failure', async () => {
    const lists: Record<string, CachedComponent[] | Error> = { 'g/a': [component('build', 'g/a')] };
    const catalog = service(fakeDiscovery({ listings: lists }));
    await catalog.load();
    lists['g/a'] = new NetworkError('HTTP 500', { statusCode: 500 });
    clock += HOUR_MS + 1;
    const snapshot = await catalog.load();
    assert.deepStrictEqual(snapshot.entries.map((entry) => entry.name), ['build']);
    assert.equal(snapshot.failures.length, 1);
    clock += 1;
    const again = await catalog.load({ refresh: true });
    assert.deepStrictEqual(again.entries.map((entry) => entry.name), ['build']);
  });

  test('a partly read group is not stored, relists after five minutes, and keeps earlier entries', async () => {
    const storage = memoryStorage();
    const lists: Record<string, CachedComponent[] | SourceListing | Error> = {
      'g/a': [component('build', 'g/a/p'), component('lint', 'g/a/p')],
    };
    const discovery = fakeDiscovery({ listings: lists });
    const catalog = service(discovery, { storage, sources: () => [{ path: 'g/a', name: 'A', type: 'group' }] });
    await catalog.load();
    assert.ok(storage.data.has(CATALOG_STORAGE_KEY));
    storage.data.clear();

    lists['g/a'] = {
      components: [component('build', 'g/a/p')],
      incomplete: { error: new NetworkError('HTTP 429', { statusCode: 429 }), failedProjects: 1, totalProjects: 2 },
    };
    clock += HOUR_MS + 1;
    const partial = await catalog.load();
    assert.equal(partial.failures.length, 1);
    assert.equal(partial.failures[0].failedProjects, 1);
    assert.deepStrictEqual(partial.entries.map((entry) => entry.name), ['build', 'lint']);
    assert.equal(storage.data.has(CATALOG_STORAGE_KEY), false);

    clock += FAILED_SOURCE_RETRY_MS - 1;
    await catalog.load();
    assert.equal(discovery.listed.length, 2);
    clock += 2;
    await catalog.load();
    assert.equal(discovery.listed.length, 3);
  });

  test('a failed re-list falls back to the stored snapshot after a restart, and keeps entries of sources that listed', async () => {
    const storage = memoryStorage();
    const sources = [{ path: 'g/a', name: 'A' }, { path: 'g/c', name: 'C' }];
    const first = { 'g/a': [component('build', 'g/a')], 'g/c': [component('lint', 'g/c')] };
    await service(fakeDiscovery({ listings: first }), { storage, sources: () => sources }).load();
    clock += HOUR_MS + 1;
    const second = { 'g/a': new NetworkError('HTTP 500', { statusCode: 500 }), 'g/c': [component('lint', 'g/c'), component('fmt', 'g/c')] };
    const snapshot = await service(fakeDiscovery({ listings: second }), { storage, sources: () => sources }).load();
    assert.deepStrictEqual(snapshot.entries.map((entry) => entry.name).sort(), ['build', 'fmt', 'lint']);
    assert.deepStrictEqual(snapshot.failures.map((failure) => failure.source), ['A']);
  });

  test('two loads at once share one listing', async () => {
    const discovery = fakeDiscovery({ listings, delayMs: 20 });
    const catalog = service(discovery);
    await Promise.all([catalog.load(), catalog.load()]);
    assert.equal(discovery.listed.length, 1);
  });

  test('refresh lists again, but a second refresh within a minute does not', async () => {
    const discovery = fakeDiscovery({ listings });
    const catalog = service(discovery);
    await catalog.load();
    clock += MIN_REFRESH_INTERVAL_MS;
    await catalog.load({ refresh: true });
    assert.equal(discovery.listed.length, 2);
    clock += MIN_REFRESH_INTERVAL_MS - 1;
    await catalog.load({ refresh: true });
    assert.equal(discovery.listed.length, 2);
    clock += 1;
    await catalog.load({ refresh: true });
    assert.equal(discovery.listed.length, 3);
  });

  test('a listing that outlasts waitMs is a ToolError, and a later load returns the finished listing', async () => {
    const discovery = fakeDiscovery({ listings, delayMs: 60 });
    const catalog = service(discovery, { waitMs: 10 });
    await assert.rejects(catalog.load(), (error: unknown) => error instanceof ToolError && /still being listed/.test(error.message));
    await new Promise((resolve) => setTimeout(resolve, 120));
    const snapshot = await catalog.load();
    assert.equal(snapshot.entries.length, 1);
    assert.equal(discovery.listed.length, 1);
  });

  test('malformed stored data is ignored', async () => {
    const fingerprint = JSON.stringify([['gitlab.com', 'project', 'g/a', '', 'A']]);
    const bad: unknown[] = [
      { schema: 2, fingerprint, fetchedAt: clock, entries: [] },
      { schema: 1, fingerprint, fetchedAt: clock, entries: 'nope' },
      'garbage',
    ];
    for (const value of bad) {
      const storage = memoryStorage();
      storage.data.set(CATALOG_STORAGE_KEY, value);
      const discovery = fakeDiscovery({ listings });
      await service(discovery, { storage }).load();
      assert.equal(discovery.listed.length, 1);
    }
  });

  test('stored entries without a name are dropped', async () => {
    const storage = memoryStorage();
    const fingerprint = JSON.stringify([['gitlab.com', 'project', 'g/a', '', 'A']]);
    const good = { name: 'ok', sourcePath: 'g/a', gitlabInstance: 'gitlab.com', description: '', inputNames: [], source: 'A' };
    storage.data.set(CATALOG_STORAGE_KEY, { schema: 1, fingerprint, fetchedAt: clock, truncated: false, entries: [{ sourcePath: 'x' }, good] });
    const discovery = fakeDiscovery({ listings });
    const snapshot = await service(discovery, { storage }).load();
    assert.deepStrictEqual(snapshot.entries.map((entry) => entry.name), ['ok']);
    assert.deepStrictEqual(discovery.listed, []);
  });

  test('find returns the entry from a fresh snapshot without listing, and undefined when stale', async () => {
    const discovery = fakeDiscovery({ listings });
    const catalog = service(discovery);
    const identity = { gitlabInstance: 'gitlab.com', sourcePath: 'g/a', name: 'build' };
    assert.equal(await catalog.find(identity), undefined);
    await catalog.load();
    const callsBefore = discovery.listed.length;
    assert.equal((await catalog.find(identity))?.name, 'build');
    assert.equal(discovery.listed.length, callsBefore);
    clock += HOUR_MS + 1;
    assert.equal(await catalog.find(identity), undefined);
    assert.equal(discovery.listed.length, callsBefore);
  });

  test('tagPatternFor finds a project source and a group source', () => {
    const sources = [
      { path: 'g/mono', tagPattern: '{name}-{version}' },
      { path: 'g/grp', type: 'group', tagPattern: 'v{version}' },
    ];
    const catalog = service(fakeDiscovery(), { sources: () => sources });
    assert.equal(catalog.tagPatternFor({ gitlabInstance: 'gitlab.com:443', sourcePath: 'G/Mono', name: 'x' }), '{name}-{version}');
    assert.equal(catalog.tagPatternFor({ gitlabInstance: 'gitlab.com', sourcePath: 'g/grp/inner', name: 'x' }), 'v{version}');
    assert.equal(catalog.tagPatternFor({ gitlabInstance: 'gitlab.com', sourcePath: 'g/else', name: 'x' }), undefined);
  });
});

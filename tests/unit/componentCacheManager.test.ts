// @mocha
/**
 * `ComponentCacheManager` persists through the runtime storage port and loads under plain Node. With
 * `eagerRefresh: false` it reads the stored cache but never goes to the network on its own.
 */

import * as assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createDefaultRuntime, getRuntime } from '../../src/core/runtime';
import { CACHE_KEY_COMPONENTS } from '../../src/constants/cache';
import {
  ComponentCacheManager,
  CURRENT_CACHE_VERSION,
  getComponentCacheManager,
} from '../../src/services/cache/componentCacheManager';
import { getComponentService } from '../../src/services/component';
import { Logger } from '../../src/utils/logger';
import type { ComponentSource } from '../../src/types/api';
import type { CachedComponent, PersistentCacheData, SourceListing } from '../../src/types/cache';
import { installFakeRuntime, restoreRuntime } from './support/fakeRuntime';

const COMPONENT: CachedComponent = {
  name: 'deploy',
  description: 'Deploys things',
  parameters: [{ name: 'stage', description: 'Stage', required: false, type: 'string', default: 'deploy' }],
  source: 'Shared CI',
  sourcePath: 'group/shared-ci',
  gitlabInstance: 'gitlab.com',
  version: '1.2.3',
  url: 'https://gitlab.com/group/shared-ci/deploy@1.2.3',
};

function storedCache(version: string, sources: ComponentSource[] = []): PersistentCacheData {
  return {
    components: [COMPONENT],
    lastRefreshTime: Date.now(),
    sources,
    projectVersionsCache: { tags: [['gitlab.com/group/shared-ci', ['1.2.3']]], defaultBranches: [] },
    version,
  };
}

// The real module objects (an `import * as` namespace is read-only), so stubbing `request` reaches HttpClient.
const requireNode = createRequire(__filename);
const http: typeof import('node:http') = requireNode('node:http');
const https: typeof import('node:https') = requireNode('node:https');

suite('ComponentCacheManager storage', () => {
  teardown(() => {
    installFakeRuntime();
    Logger.getInstance().reloadLogLevel();
    restoreRuntime();
  });

  test('loads a current cache from storage and writes the same shape back', async () => {
    installFakeRuntime({}, { storage: createDefaultRuntime().storage });
    const stored = storedCache(CURRENT_CACHE_VERSION);
    await getRuntime().storage.update(CACHE_KEY_COMPONENTS, stored);

    const manager = new ComponentCacheManager({ eagerRefresh: false });
    await manager.ensureInitialized();
    assert.equal(manager.getCacheInfo().size, 1);

    await getRuntime().storage.update(CACHE_KEY_COMPONENTS, undefined);
    manager.persistComponentState();
    await manager.flush();

    assert.deepStrictEqual(await getRuntime().storage.get(CACHE_KEY_COMPONENTS), stored);
    manager.dispose();
  });

  test('discards a cache stored under an older schema version', async () => {
    const fake = installFakeRuntime({ logLevel: 'INFO' }, { storage: createDefaultRuntime().storage });
    Logger.getInstance().reloadLogLevel();
    await getRuntime().storage.update(CACHE_KEY_COMPONENTS, storedCache('1.3.0'));

    const manager = new ComponentCacheManager({ eagerRefresh: false });
    await manager.ensureInitialized();

    assert.equal(manager.getCacheInfo().size, 0);
    assert.ok(fake.lines.some((line) => line.includes(`Cache schema upgrade (1.3.0 -> ${CURRENT_CACHE_VERSION})`)));
    manager.dispose();
  });

  test('does not read storage or the network until initialized', async () => {
    installFakeRuntime({}, { storage: createDefaultRuntime().storage });
    await getRuntime().storage.update(CACHE_KEY_COMPONENTS, storedCache(CURRENT_CACHE_VERSION));

    const manager = new ComponentCacheManager({ eagerRefresh: false });
    assert.equal(manager.getCacheInfo().size, 0);

    const first = manager.ensureInitialized();
    assert.equal(manager.ensureInitialized(), first);
    await first;
    assert.equal(manager.getCacheInfo().size, 1);
    manager.dispose();
  });

  test('keeps an entry added before the stored cache finished loading', async () => {
    installFakeRuntime({}, { storage: createDefaultRuntime().storage });
    await getRuntime().storage.update(CACHE_KEY_COMPONENTS, storedCache(CURRENT_CACHE_VERSION));

    const manager = new ComponentCacheManager({ eagerRefresh: false });
    manager.addDynamicComponent({ ...COMPONENT, name: 'lint' });
    await manager.getComponents();

    assert.deepStrictEqual((await manager.getComponents()).map((component) => component.name).sort(), ['deploy', 'lint']);
    manager.dispose();
  });

  test('ensureLoaded makes stored entries visible to peekCache without a refresh', async () => {
    installFakeRuntime({}, { storage: createDefaultRuntime().storage });
    await getRuntime().storage.update(CACHE_KEY_COMPONENTS, storedCache(CURRENT_CACHE_VERSION));

    const manager = new ComponentCacheManager({ eagerRefresh: false });
    assert.equal(manager.peekCache().components.length, 0);
    await manager.ensureLoaded();

    assert.equal(manager.peekCache().components.length, 1);
    manager.dispose();
  });

  test('reports memory-only storage unless the port is persistent', () => {
    installFakeRuntime();
    const manager = new ComponentCacheManager({ eagerRefresh: false });

    assert.equal(manager.getCacheInfo().isPersistent, false);
    installFakeRuntime({}, { storage: { ...createDefaultRuntime().storage, persistent: true } });
    assert.equal(manager.getCacheInfo().isPersistent, true);
    manager.dispose();
  });
});

// #332: the stored cache looked fresh after componentSources changed while VS Code was closed.
suite('ComponentCacheManager with changed componentSources', () => {
  const SHARED: ComponentSource = { name: 'Shared CI', path: 'group/shared-ci' };
  const TOOLS: ComponentSource = { name: 'Tools', path: 'group/tools' };
  const AD_HOC: CachedComponent = { ...COMPONENT, name: 'scan', source: 'gitlab.com/other/scan', sourcePath: 'other/scan' };

  /** A manager over `stored`, whose project fetches are recorded and return one component per source. */
  async function openManager(configured: ComponentSource[], stored: PersistentCacheData, eagerRefresh = true) {
    const settings = { componentSources: configured };
    installFakeRuntime(settings, { storage: createDefaultRuntime().storage });
    await getRuntime().storage.update(CACHE_KEY_COMPONENTS, stored);
    const manager = new ComponentCacheManager({ eagerRefresh });
    const fetched: string[] = [];
    const { projectCache } = manager as unknown as { projectCache: { fetchComponentsFromProject: unknown } };
    projectCache.fetchComponentsFromProject = async (gitlabInstance: string, path: string, source: string) => {
      await new Promise((resolve) => setImmediate(resolve));
      fetched.push(path);
      return { components: [{ ...COMPONENT, gitlabInstance, source, sourcePath: path, availableVersions: ['1.2.3'] }] };
    };
    return { manager, fetched, settings };
  }

  const sourceNames = async (manager: ComponentCacheManager) =>
    (await manager.getComponents()).map((component) => component.source);

  teardown(() => restoreRuntime());

  test('refetches at startup when the sources differ from the stored ones', async () => {
    const { manager, fetched } = await openManager([TOOLS], storedCache(CURRENT_CACHE_VERSION, [SHARED]));
    await manager.ensureInitialized();

    assert.deepStrictEqual(fetched, ['group/tools']);
    assert.deepStrictEqual(await sourceNames(manager), ['Tools']);
    manager.dispose();
  });

  test('keeps the stored cache when the sources are the same', async () => {
    const { manager, fetched } = await openManager([{ ...SHARED }], storedCache(CURRENT_CACHE_VERSION, [SHARED]));
    await manager.ensureSourcesCurrent();
    await manager.ensureInitialized();

    assert.deepStrictEqual(await sourceNames(manager), ['Shared CI']);
    assert.deepStrictEqual(fetched, []);
    manager.dispose();
  });

  test('refetches once when the stored cache does not say which sources it came from', async () => {
    const unlabelled = storedCache(CURRENT_CACHE_VERSION);
    delete unlabelled.sources;
    const { manager, fetched } = await openManager([TOOLS], unlabelled);
    await manager.ensureInitialized();
    await manager.ensureSourcesCurrent();

    assert.deepStrictEqual(fetched, ['group/tools']);
    manager.dispose();
  });

  test('drops only the components of removed sources before any refetch', async () => {
    const kept: CachedComponent = { ...COMPONENT, source: TOOLS.name, sourcePath: TOOLS.path };
    const stored = { ...storedCache(CURRENT_CACHE_VERSION, [SHARED, TOOLS]), components: [COMPONENT, kept, AD_HOC] };
    const { manager, fetched } = await openManager([TOOLS], stored, false);
    await manager.ensureLoaded();

    assert.deepStrictEqual(manager.peekCache().components.map((component) => component.source), [kept.source, AD_HOC.source]);
    assert.deepStrictEqual(fetched, []);
    manager.dispose();
  });

  test('ensureSourcesCurrent waits for a refresh that something else started', async () => {
    const { manager, fetched } = await openManager([TOOLS], storedCache(CURRENT_CACHE_VERSION, [SHARED]));
    void manager.getComponents();
    await manager.ensureSourcesCurrent();

    assert.deepStrictEqual(await sourceNames(manager), ['Tools']);
    assert.deepStrictEqual(fetched, ['group/tools']);
    manager.dispose();
  });

  test('ensureSourcesCurrent refetches again when the sources change during a refresh', async () => {
    const { manager, fetched, settings } = await openManager([TOOLS], storedCache(CURRENT_CACHE_VERSION, [TOOLS]), false);
    const running = manager.refreshComponents();
    await manager.ensureLoaded();
    await Promise.resolve();
    settings.componentSources = [SHARED];
    await manager.ensureSourcesCurrent();
    await running;

    assert.deepStrictEqual(fetched, ['group/tools', 'group/shared-ci']);
    assert.deepStrictEqual(await sourceNames(manager), ['Shared CI']);
    manager.dispose();
  });

  test('getComponents refetches a fresh cache that came from other sources', async () => {
    const { manager, fetched } = await openManager([TOOLS], storedCache(CURRENT_CACHE_VERSION, [SHARED]), false);
    await manager.getComponents();
    await manager.refreshComponents();

    assert.deepStrictEqual(fetched, ['group/tools']);
    manager.dispose();
  });

  test('stores the sources it refreshed from', async () => {
    const { manager } = await openManager([TOOLS], storedCache(CURRENT_CACHE_VERSION, [SHARED]));
    await manager.ensureInitialized();
    await manager.flush();

    const saved = await getRuntime().storage.get<PersistentCacheData>(CACHE_KEY_COMPONENTS);
    assert.deepStrictEqual(saved?.sources, [TOOLS]);
    manager.dispose();
  });
});

suite('services under plain Node', () => {
  const originalRequests = { http: http.request, https: https.request };
  const requests: string[] = [];

  setup(() => {
    const record = (protocol: string) => (() => {
      requests.push(protocol);
      throw new Error('unexpected network call');
    }) as unknown as typeof http.request;
    Object.assign(http, { request: record('http') });
    Object.assign(https, { request: record('https') });
  });

  teardown(() => {
    Object.assign(http, { request: originalRequests.http });
    Object.assign(https, { request: originalRequests.https });
  });

  test('the singletons start with eagerRefresh off and make no network calls', async () => {
    const service = getComponentService();
    const manager = getComponentCacheManager({ eagerRefresh: false });
    await manager.ensureInitialized();

    assert.equal(manager, getComponentCacheManager());
    assert.equal(manager.getCacheInfo().size, 0);
    assert.deepStrictEqual(await service.getTokenInstances(), []);
    assert.deepStrictEqual(requests, []);
  });
});

// #428: a group with unreadable projects loaded only part of its components, with no sign of it.
suite('ComponentCacheManager with partly read sources', () => {
  const GROUP: ComponentSource = { name: 'Grp', path: 'group/all', type: 'group' };
  const PROJECT: ComponentSource = { name: 'Solo', path: 'group/solo' };

  function openManager(configured: ComponentSource[], listings: Record<string, SourceListing>) {
    installFakeRuntime({ componentSources: configured }, { storage: createDefaultRuntime().storage });
    const manager = new ComponentCacheManager({ eagerRefresh: false });
    const caches = manager as unknown as {
      groupCache: { fetchComponentsFromGroup: unknown };
      projectCache: { fetchComponentsFromProject: unknown };
    };
    const answer = async (_instance: string, path: string): Promise<SourceListing> => listings[path];
    caches.groupCache.fetchComponentsFromGroup = answer;
    caches.projectCache.fetchComponentsFromProject = answer;
    return manager;
  }

  teardown(() => restoreRuntime());

  test('keeps the components of a partly read group and records how many projects failed', async () => {
    const manager = openManager([GROUP], {
      'group/all': {
        components: [{ ...COMPONENT, source: 'Grp', sourcePath: 'group/all/a', availableVersions: ['1.2.3'] }],
        incomplete: { error: new Error('HTTP 429: slow down'), failedProjects: 3, totalProjects: 120 },
      },
    });
    await manager.refreshComponents();

    assert.deepStrictEqual((await manager.getComponents()).map((component) => component.sourcePath), ['group/all/a']);
    assert.equal(manager.getSourceErrors().get('Grp'), '3 of 120 projects could not be read: HTTP 429: slow down');
    manager.dispose();
  });

  test('records a partly read project source', async () => {
    const manager = openManager([PROJECT], {
      'group/solo': { components: [{ ...COMPONENT, availableVersions: ['1.2.3'] }], incomplete: { error: new Error('HTTP 429') } },
    });
    await manager.refreshComponents();

        assert.equal(manager.getSourceErrors().get('Solo'), 'Some components could not be read: HTTP 429');
    manager.dispose();
  });

  test('records no error for a fully read source', async () => {
    const manager = openManager([PROJECT], { 'group/solo': { components: [{ ...COMPONENT, availableVersions: ['1.2.3'] }] } });
    await manager.refreshComponents();

    assert.equal(manager.getSourceErrors().size, 0);
    manager.dispose();
  });
});

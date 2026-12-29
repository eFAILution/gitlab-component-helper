/** A component that follows a branch gets refetched once the branch moves, whichever feature looked it up first. */

import * as assert from 'node:assert/strict';
import { BranchRefresher } from '../../src/services/cache/branchRefresher';
import type { CachedComponent } from '../../src/types/cache';

const MINUTE = 60_000;
const input = (name: string) => ({ name, description: '', required: false, type: 'string' });

const entryOn = (version: string, overrides: Partial<CachedComponent> = {}): CachedComponent => ({
  name: 'deploy',
  description: 'old',
  parameters: [input('stage')],
  source: 'Shared CI',
  sourcePath: 'group/proj',
  gitlabInstance: 'gitlab.com',
  version,
  url: 'https://gitlab.com/group/proj', // the source list may store a URL without the component or ref
  ...overrides,
});

/** A refresher over a fake GitLab whose branch HEAD and inputs a test can change. */
function setup(gitlab: { head: string | null; isTag?: boolean | null; inputs?: string[]; fetchError?: Error }) {
  const calls: string[] = [];
  const added: CachedComponent[] = [];
  /** What the cache holds by the time a refetch is stored; the entry being refreshed unless a test replaces it. */
  const cache: { components?: CachedComponent[] } = {};
  let clock = 10 * MINUTE;
  let changes = 0;
  const refresher = new BranchRefresher(
    {
      addDynamicComponent: (component) => added.push(component),
      peekCache: () => ({ components: cache.components ?? [entryOn('main')], clearedAt: 0 }),
      persistComponentState: () => undefined,
    },
    {
      isRefATag: async () => { calls.push('tag'); return gitlab.isTag ?? (gitlab.isTag === null ? null : false); },
      resolveBranchSha: async () => { calls.push('head'); return gitlab.head; },
      getComponentFromUrl: async (url) => {
        assert.equal(url, 'https://gitlab.com/group/proj/deploy@main');
        calls.push('fetch');
        if (gitlab.fetchError) throw gitlab.fetchError;
        return { name: 'deploy', description: 'new', parameters: (gitlab.inputs ?? ['stage']).map(input) };
      },
    },
    () => clock,
  );
  refresher.onDidChangeInputs(() => { changes += 1; });
  return { refresher, calls, added, cache, gitlab, now: () => clock, advance: (ms: number) => { clock += ms; }, changes: () => changes };
}

suite('BranchRefresher', () => {
  test('a moved branch is refetched, cached with its new commit, and announced', async () => {
    const h = setup({ head: 'def', inputs: ['stage', 'region'] });

    const current = await h.refresher.refresh(entryOn('main', { refType: 'branch', resolvedSha: 'abc', cachedAt: 0 }));

    assert.deepStrictEqual(current.parameters.map((p) => p.name), ['stage', 'region']);
    assert.deepStrictEqual(h.added, [current]);
    assert.equal(current.resolvedSha, 'def');
    assert.equal(current.cachedAt, h.now());
    assert.equal(current.source, 'Shared CI');
    assert.equal(h.changes(), 1);
  });

  test('a branch that has not moved is kept, and not checked again for a minute', async () => {
    const h = setup({ head: 'abc' });
    const entry = entryOn('main', { refType: 'branch', resolvedSha: 'abc', cachedAt: 0 });

    assert.equal(await h.refresher.refresh(entry), entry);
    h.advance(MINUTE - 1);
    await h.refresher.refresh(entry);
    assert.deepStrictEqual(h.calls, ['head']);

    h.advance(1);
    await h.refresher.refresh(entry);
    assert.deepStrictEqual(h.calls, ['head', 'head']);
    assert.equal(h.changes(), 0);
  });

  test('looking up an entry often does not push its next check back', async () => {
    const h = setup({ head: 'def' });
    const entry = entryOn('main', { refType: 'branch', resolvedSha: 'abc', cachedAt: h.now() });

    for (let i = 0; i < 5; i++) {
      h.advance(MINUTE / 5 - 1);
      await h.refresher.refresh(entry);
    }
    assert.deepStrictEqual(h.calls, []);

    h.advance(5);
    await h.refresher.refresh(entry);
    assert.deepStrictEqual(h.calls, ['head', 'fetch']);
  });

  test('an entry with no recorded commit is refetched once, and stays quiet when its inputs are the same', async () => {
    const h = setup({ head: 'abc' });

    const current = await h.refresher.refresh(entryOn('main'));
    assert.deepStrictEqual(h.calls, ['tag', 'head', 'fetch']);
    assert.equal(current.resolvedSha, 'abc');
    assert.equal(h.changes(), 0);

    h.advance(MINUTE);
    await h.refresher.refresh(current);
    assert.deepStrictEqual(h.calls, ['tag', 'head', 'fetch', 'head']);
  });

  test('a tag is looked up once and a commit never', async () => {
    const h = setup({ head: 'abc', isTag: true });
    const tag = entryOn('1.0.0');

    await h.refresher.refresh(tag);
    h.advance(MINUTE);
    await h.refresher.refresh(tag);
    await h.refresher.refresh(entryOn('a'.repeat(40)));

    assert.deepStrictEqual(h.calls, ['tag']);
    assert.equal(tag.refType, 'tag');
  });

  test('when GitLab cannot answer, the entry stands and the next try waits a minute', async () => {
    const entry = entryOn('main');
    const h = setup({ head: null, isTag: null });

    assert.equal(await h.refresher.refresh(entry), entry);
    await h.refresher.refresh(entry);
    assert.deepStrictEqual(h.calls, ['tag']);
    assert.equal(entry.refType, undefined, 'an unknown ref must not be stored as a branch');

    h.gitlab.isTag = false;
    h.advance(MINUTE);
    assert.equal(await h.refresher.refresh(entry), entry);
    assert.deepStrictEqual(h.calls, ['tag', 'tag', 'head']);
  });

  test('a failed refetch keeps the old entry and its old commit, so it is tried again', async () => {
    const h = setup({ head: 'def', fetchError: new Error('offline') });
    const entry = entryOn('main', { refType: 'branch', resolvedSha: 'abc', cachedAt: 0 });

    assert.equal(await h.refresher.refresh(entry), entry);
    assert.equal(entry.resolvedSha, 'abc');
    assert.deepStrictEqual(h.added, []);

    h.gitlab.fetchError = undefined;
    h.advance(MINUTE);
    assert.equal((await h.refresher.refresh(entry)).resolvedSha, 'def');
  });

  test('a full refresh during the check keeps its newer details, and a dropped entry stays dropped', async () => {
    const h = setup({ head: 'def' });
    const entry = entryOn('main', { refType: 'branch', resolvedSha: 'abc', cachedAt: 0, availableVersions: ['main'] });
    h.cache.components = [entryOn('main', { source: 'Renamed', availableVersions: ['1.0.0', 'main'] })];

    const current = await h.refresher.refresh(entry);
    assert.equal(current.source, 'Renamed');
    assert.deepStrictEqual(current.availableVersions, ['1.0.0', 'main']);
    assert.equal(current.refType, 'branch');
    assert.deepStrictEqual(h.added, [current]);

    h.cache.components = [];
    h.advance(MINUTE);
    assert.equal((await h.refresher.refresh(entry)).description, 'new');
    assert.equal(h.added.length, 1);
  });

  test('lookups at the same time share one check', async () => {
    const h = setup({ head: 'def' });
    const entry = entryOn('main', { refType: 'branch', resolvedSha: 'abc', cachedAt: 0 });

    const [hover, completion] = await Promise.all([h.refresher.refresh(entry), h.refresher.refresh({ ...entry })]);

    assert.equal(hover, completion);
    assert.deepStrictEqual(h.calls, ['head', 'fetch']);
  });
});

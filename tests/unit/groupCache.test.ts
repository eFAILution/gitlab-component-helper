// @mocha
/**
 * `GroupCache` lists a group's projects (every page) and scans each one. A project whose read failed makes the
 * group listing incomplete, so the caller doesn't treat it as healthy. The service and project cache are fakes, so
 * nothing leaves the process.
 */

import * as assert from 'node:assert/strict';
import { extractStatusCode, NetworkError } from '../../src/errors';
import { GroupCache } from '../../src/services/cache/groupCache';
import type { ProjectCache } from '../../src/services/cache/projectCache';
import { getComponentService } from '../../src/services/component';
import type { GitLabGroupProject } from '../../src/types/api';
import type { CachedComponent, SourceListing } from '../../src/types/cache';
import { installFakeRuntime, restoreRuntime } from './support/fakeRuntime';

const PROJECT_COUNT = 250;

function project(index: number): GitLabGroupProject {
  return { id: index, name: `p${index}`, path_with_namespace: `g/p${index}` } as GitLabGroupProject;
}

function component(path: string): CachedComponent {
  return {
    name: 'build',
    description: '',
    parameters: [],
    source: 'Grp',
    sourcePath: path,
    gitlabInstance: 'gitlab.com',
    version: 'main',
    url: `https://gitlab.com/${path}/build@main`,
  };
}

suite('GroupCache', () => {
  const service = getComponentService();
  const originals = { fetchAllPages: service.fetchAllPages, getToken: service.getTokenForInstance };
  let pagesRequested: string[] = [];

  /** A group of `count` projects; `listings` decides what each project's scan returns or throws. */
  function groupOf(count: number, listings: (path: string) => SourceListing | Error): GroupCache {
    pagesRequested = [];
    service.getTokenForInstance = (async () => undefined) as typeof service.getTokenForInstance;
    service.fetchAllPages = (async (url: string) => {
      pagesRequested.push(url);
      return Array.from({ length: count }, (_, index) => project(index));
    }) as unknown as typeof service.fetchAllPages;
    const projectCache = {
      fetchComponentsFromProject: async (_instance: string, path: string): Promise<SourceListing> => {
        const listing = listings(path);
        if (listing instanceof Error) throw listing;
        return listing;
      },
    } as unknown as ProjectCache;
    return new GroupCache(projectCache);
  }

  const ok = (path: string): SourceListing => ({ components: [component(path)] });
  const status = (code: number): NetworkError => new NetworkError(`HTTP ${code}`, { statusCode: code });

  setup(() => installFakeRuntime());
  teardown(() => {
    service.fetchAllPages = originals.fetchAllPages;
    service.getTokenForInstance = originals.getToken;
    restoreRuntime();
  });

  test('reads every project, not just the first page of 100', async () => {
    const group = groupOf(PROJECT_COUNT, ok);

    const listing = await group.fetchComponentsFromGroup('gitlab.com', 'g', 'Grp');

    assert.equal(listing.components.length, PROJECT_COUNT);
    assert.equal(listing.incomplete, undefined);
    assert.equal(pagesRequested.length, 1);
    assert.match(pagesRequested[0], /include_subgroups=true/);
    assert.doesNotMatch(pagesRequested[0], /per_page/);
  });

  test('one rate-limited project makes the listing incomplete and keeps the other projects', async () => {
    const group = groupOf(10, (path) => (path === 'g/p3' ? status(429) : ok(path)));

    const listing = await group.fetchComponentsFromGroup('gitlab.com', 'g', 'Grp');

    assert.equal(listing.components.length, 9);
    assert.equal(listing.incomplete?.failedProjects, 1);
    assert.equal(listing.incomplete?.totalProjects, 10);
    assert.equal(extractStatusCode(listing.incomplete?.error), 429);
  });

  test('a project listing that came back incomplete counts, and its components are kept', async () => {
    const error = status(429);
    const group = groupOf(4, (path) => (path === 'g/p1' ? { components: [component(path)], incomplete: { error } } : ok(path)));

    const listing = await group.fetchComponentsFromGroup('gitlab.com', 'g', 'Grp');

    assert.equal(listing.components.length, 4);
    assert.equal(listing.incomplete?.failedProjects, 1);
    assert.equal(listing.incomplete?.totalProjects, 4);
    assert.equal(listing.incomplete?.error, error);
  });

  test('projects answering 403 or 404 are skipped without counting', async () => {
    const group = groupOf(6, (path) => (path === 'g/p0' ? status(403) : path === 'g/p1' ? status(404) : ok(path)));

    const listing = await group.fetchComponentsFromGroup('gitlab.com', 'g', 'Grp');

    assert.equal(listing.components.length, 4);
    assert.equal(listing.incomplete, undefined);
  });

  test('failing to list the group itself still throws', async () => {
    const group = groupOf(1, ok);
    service.fetchAllPages = (async () => {
      throw status(500);
    }) as unknown as typeof service.fetchAllPages;

    await assert.rejects(group.fetchComponentsFromGroup('gitlab.com', 'g', 'Grp'), /500/);
  });
});

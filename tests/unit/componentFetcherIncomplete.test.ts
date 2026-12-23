// @mocha
/**
 * `fetchCatalogData` must not cache a result built after a request failed (a rate limit, a timeout): the next call
 * has to read GitLab again. The HTTP client here is a fake, so nothing leaves the process.
 */

import * as assert from 'node:assert/strict';
import { extractStatusCode, NetworkError } from '../../src/errors';
import { ComponentFetcher } from '../../src/services/component/componentFetcher';
import { TokenManager } from '../../src/services/component/tokenManager';
import { UrlParser } from '../../src/services/component/urlParser';
import type { HttpClient } from '../../src/utils/httpClient';
import { installFakeRuntime, restoreRuntime } from './support/fakeRuntime';

const PROJECT = { id: 7, name: 'ci', default_branch: 'main' };
const TEMPLATE = 'spec:\n  inputs:\n    stage:\n      default: "test"\n---\njob:\n  script:\n    - echo\n';
const TOO_MANY_REQUESTS = 429;
const NOT_FOUND = 404;

interface FakeOptions {
  /** HTTP status the tree listing fails with, or `undefined` to answer. */
  treeStatus?: number;
  /** HTTP status the raw template file fails with. */
  fileStatus?: number;
}

function createFakeHttp(options: FakeOptions, calls: { trees: number }): HttpClient {
  const fake = {
    fetchJson: async () => PROJECT,
    fetchAllPages: async () => {
      calls.trees++;
      if (options.treeStatus) throw new NetworkError(`HTTP ${options.treeStatus}`, { statusCode: options.treeStatus });
      return [{ id: 'a', name: 'deploy.yml', type: 'blob', path: 'templates/deploy.yml', mode: '100644' }];
    },
    fetchText: async () => {
      if (options.fileStatus) throw new NetworkError(`HTTP ${options.fileStatus}`, { statusCode: options.fileStatus });
      return TEMPLATE;
    },
    processBatch: async <T, R>(items: T[], processor: (item: T) => Promise<R>) => Promise.all(items.map(processor)),
  };
  return fake as unknown as HttpClient;
}

suite('ComponentFetcher incomplete catalog data', () => {
  setup(() => {
    installFakeRuntime();
  });
  teardown(restoreRuntime);

  const fetcherFor = (options: FakeOptions, calls: { trees: number }) =>
    new ComponentFetcher(createFakeHttp(options, calls), new TokenManager(), new UrlParser());

  test('does not cache a result when the tree listing failed (no files found)', async () => {
    const calls = { trees: 0 };
    const fetcher = fetcherFor({ treeStatus: TOO_MANY_REQUESTS }, calls);

    const first = await fetcher.fetchCatalogData('gitlab.example.com', 'group/ci');
    await fetcher.fetchCatalogData('gitlab.example.com', 'group/ci');

    assert.deepStrictEqual(first.components, []);
    assert.equal(extractStatusCode(first.readError), TOO_MANY_REQUESTS);
    assert.equal(calls.trees, 2);
  });

  test('does not cache a result when a template file failed to read', async () => {
    const calls = { trees: 0 };
    const fetcher = fetcherFor({ fileStatus: TOO_MANY_REQUESTS }, calls);

    const first = await fetcher.fetchCatalogData('gitlab.example.com', 'group/ci');
    await fetcher.fetchCatalogData('gitlab.example.com', 'group/ci');

    assert.notEqual(first.readError, undefined);
    assert.equal(calls.trees, 2);
  });

  test('caches a complete result, without a readError', async () => {
    const calls = { trees: 0 };
    const fetcher = fetcherFor({}, calls);

    const first = await fetcher.fetchCatalogData('gitlab.example.com', 'group/ci');
    await fetcher.fetchCatalogData('gitlab.example.com', 'group/ci');

    assert.deepStrictEqual(first.components.map((component) => component.name), ['deploy']);
    assert.equal('readError' in first, false);
    assert.equal(calls.trees, 1);
  });

  test('caches a project that answers 404 (no templates folder)', async () => {
    const calls = { trees: 0 };
    const fetcher = fetcherFor({ treeStatus: NOT_FOUND }, calls);

    await fetcher.fetchCatalogData('gitlab.example.com', 'group/ci');
    await fetcher.fetchCatalogData('gitlab.example.com', 'group/ci');

    assert.equal(calls.trees, 1);
  });
});

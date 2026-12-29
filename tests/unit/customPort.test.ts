// @mocha
/**
 * A self-hosted instance on a custom port keeps its port from the reference to the request and the token lookup
 * (#324). The HTTP client is a fake, so nothing leaves the process.
 */

import * as assert from 'node:assert/strict';
import { serverHostWithPort } from '../../src/cli/main';
import { parseGitLabRemoteUrl } from '../../src/core/gitRemote';
import { findComponentInCache, parseComponentRef } from '../../src/core/validation/componentLookup';
import { NetworkError } from '../../src/errors';
import { pickHoverCacheEntry } from '../../src/providers/hoverCacheLookup';
import { ComponentFetcher } from '../../src/services/component/componentFetcher';
import { TokenManager } from '../../src/services/component/tokenManager';
import { UrlParser } from '../../src/services/component/urlParser';
import type { CachedComponent } from '../../src/types/cache';
import type { HttpClient } from '../../src/utils/httpClient';
import { installFakeRuntime, restoreRuntime } from './support/fakeRuntime';

suite('GitLab on a custom port', () => {
  teardown(restoreRuntime);

  test('fetching a component asks the port in its reference, for requests and for the token', async () => {
    const hosts: string[] = [];
    const prompted: string[] = [];
    const refuse = async (url: string) => {
      hosts.push(new URL(url).host);
      throw new NetworkError('HTTP 401', { statusCode: 401 });
    };
    installFakeRuntime({}, {
      authPrompt: { promptForToken: async (instance: string) => { prompted.push(instance); return undefined; } },
    });
    const http = { fetchJson: refuse, fetchText: refuse, fetchAllPages: refuse } as unknown as HttpClient;
    const fetcher = new ComponentFetcher(http, new TokenManager(), new UrlParser());

    await fetcher.fetchComponentMetadata('https://gitlab.internal:8443/group/project/deploy@1.0.0').catch(() => null);

    assert.ok(hosts.length > 0);
    assert.deepStrictEqual([...new Set(hosts)], ['gitlab.internal:8443']);
    assert.deepStrictEqual([...new Set(prompted)], ['gitlab.internal:8443']);
  });

  test('hover and validation find the component cached for that port, and not one from another port', () => {
    const cached = (gitlabInstance: string): CachedComponent => ({
      name: 'deploy', description: '', parameters: [], source: 'Internal', sourcePath: 'group/project', gitlabInstance, version: '1.0.0', url: '',
    });
    const url = 'https://gitlab.internal:8443/group/project/deploy@1.0.0';
    const identity = parseComponentRef(url);
    assert.ok(identity);

    const components = [cached('gitlab.internal'), cached('gitlab.internal:8443')];
    assert.strictEqual(pickHoverCacheEntry(components, identity)?.entry.gitlabInstance, 'gitlab.internal:8443');
    assert.strictEqual(findComponentInCache(components, url)?.context?.gitlabInstance, 'gitlab.internal:8443');
    assert.strictEqual(findComponentInCache([cached('gitlab.internal')], url), null);
  });

  test('an https remote keeps its port; an ssh remote has no web port to keep', () => {
    assert.strictEqual(parseGitLabRemoteUrl('https://gitlab.internal:8443/g/p.git')?.gitlabInstance, 'gitlab.internal:8443');
    assert.strictEqual(parseGitLabRemoteUrl('https://gitlab.com:443/g/p.git')?.gitlabInstance, 'gitlab.com');
    assert.strictEqual(parseGitLabRemoteUrl('git@gitlab.internal:g/p.git')?.gitlabInstance, 'gitlab.internal');
  });

  test('the CLI takes the port from CI_SERVER_FQDN, only for the same server', () => {
    const env = { CI_SERVER_FQDN: 'gitlab.internal:8443' };
    assert.strictEqual(serverHostWithPort('gitlab.internal', env), 'gitlab.internal:8443');
    assert.strictEqual(serverHostWithPort('other.example', env), 'other.example');
    assert.strictEqual(serverHostWithPort('gitlab.internal', {}), 'gitlab.internal');
    assert.strictEqual(serverHostWithPort(undefined, env), undefined);
  });
});

// @mocha
import * as assert from 'node:assert/strict';
import type { CachedComponent } from '../../src/types/cache';
import {
  cachedToHoverComponent,
  latestStableForPin,
  pickHoverCacheEntry,
  placeholderHoverComponent,
} from '../../src/providers/hoverCacheLookup';

const identity = { gitlabInstance: 'gitlab.com', sourcePath: 'g/p', name: 'deploy', version: '1.0.0' };

function cached(version: string, extra: Partial<CachedComponent> = {}): CachedComponent {
  return {
    name: 'deploy', description: `d-${version}`, parameters: [], source: 'S', sourcePath: 'g/p',
    gitlabInstance: 'gitlab.com', version, url: '', ...extra,
  };
}

suite('pickHoverCacheEntry', () => {
  test('prefers the referenced version and borrows version lists from any sibling entry', () => {
    const hit = pickHoverCacheEntry([cached('2.0.0', { availableVersions: ['2.0.0', '1.0.0'] }), cached('1.0.0')], identity);
    assert.strictEqual(hit?.entry.version, '1.0.0');
    assert.deepStrictEqual(hit?.availableVersions, ['2.0.0', '1.0.0']);
  });

  test('falls back to another version, and misses when the component is not cached', () => {
    assert.strictEqual(pickHoverCacheEntry([cached('3.0.0')], identity)?.entry.version, '3.0.0');
    assert.strictEqual(pickHoverCacheEntry([cached('1.0.0', { name: 'other' })], identity), undefined);
  });

  test('reports no versions when none are cached', () => {
    assert.strictEqual(pickHoverCacheEntry([cached('1.0.0')], identity)?.availableVersions, undefined);
  });
});

suite('hover component shapes', () => {
  test('cached entry is labelled with the version the file references', () => {
    const component = cachedToHoverComponent(cached('3.0.0'), identity, 'https://x');
    assert.strictEqual(component.version, '1.0.0');
    assert.strictEqual(component.description, 'd-3.0.0');
    assert.deepStrictEqual(component.context, { gitlabInstance: 'gitlab.com', path: 'g/p' });
  });

  test('placeholder carries identity only', () => {
    const component = placeholderHoverComponent(identity, 'https://x');
    assert.deepStrictEqual([component.name, component.description, component.parameters, component.version], ['deploy', '', [], '1.0.0']);
  });
});

suite('latestStableForPin', () => {
  test('only for a clean semver pin with known versions', () => {
    assert.strictEqual(latestStableForPin('1.0.0', ['main', '1.0.0', '2.1.0']), '2.1.0');
    assert.strictEqual(latestStableForPin('main', ['2.1.0']), undefined);
    assert.strictEqual(latestStableForPin('1.0.0', undefined), undefined);
    assert.strictEqual(latestStableForPin(undefined, ['1.0.0']), undefined);
  });
});

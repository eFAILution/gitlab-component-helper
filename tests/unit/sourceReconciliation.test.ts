// @mocha
/**
 * Tests src/services/cache/sourceReconciliation.ts — the pure helper that maps a dynamically fetched component (whose
 * `source` is synthesized as `instance/path`) back onto the configured source it belongs to, so hover-fetched entries
 * merge into their source group instead of spawning a phantom top-level instance node in the component browser.
 */

import * as assert from 'node:assert/strict';
import { carryOverComponents, reconcileComponentSource } from '../../src/services/cache/sourceReconciliation';
import { CachedComponent } from '../../src/types/cache';
import { ComponentSource } from '../../src/types/api';

const dynamicComponent = (overrides: Partial<CachedComponent> = {}): CachedComponent => ({
  name: 'markdown-lint',
  description: 'Component/Project does not have a description',
  parameters: [],
  source: 'gitlab.com/yu-life/infrastructure/yulife-devops-shared-config',
  sourcePath: 'yu-life/infrastructure/yulife-devops-shared-config',
  gitlabInstance: 'gitlab.com',
  version: 'markdown-lint-1',
  url: '',
  ...overrides,
});

const configuredSource: ComponentSource = {
  name: 'yulife-devops-shared-config',
  path: 'yu-life/infrastructure/yulife-devops-shared-config',
  gitlabInstance: 'gitlab.com',
  type: 'project',
  tagPattern: '{name}-{version}',
};

suite('reconcileComponentSource', () => {
  test('adopts the configured source name when instance + path match', () => {
    const result = reconcileComponentSource(dynamicComponent(), [configuredSource]);
    assert.equal(result.source, 'yulife-devops-shared-config');
  });

  test('fills in the configured tagPattern when the component has none', () => {
    const result = reconcileComponentSource(dynamicComponent(), [configuredSource]);
    assert.equal(result.tagPattern, '{name}-{version}');
  });

  test('keeps a tagPattern already on the component over the configured one', () => {
    const result = reconcileComponentSource(
      dynamicComponent({ tagPattern: '{name}/{version}' }),
      [configuredSource],
    );
    assert.equal(result.tagPattern, '{name}/{version}');
  });

  test('leaves the component untouched when no source matches', () => {
    const component = dynamicComponent({ sourcePath: 'some/other/project' });
    const result = reconcileComponentSource(component, [configuredSource]);
    assert.equal(result.source, component.source);
    assert.equal(result.tagPattern, undefined);
  });

  test('does not match across different gitlab instances', () => {
    const component = dynamicComponent({ gitlabInstance: 'gitlab.example.com' });
    const result = reconcileComponentSource(component, [configuredSource]);
    assert.equal(result.source, component.source);
  });

  test('normalizes an https:// prefix on the configured instance before matching', () => {
    const result = reconcileComponentSource(dynamicComponent(), [
      { ...configuredSource, gitlabInstance: 'https://gitlab.com' },
    ]);
    assert.equal(result.source, 'yulife-devops-shared-config');
  });

  test('defaults a source with no gitlabInstance to gitlab.com', () => {
    const result = reconcileComponentSource(dynamicComponent(), [
      { name: configuredSource.name, path: configuredSource.path },
    ]);
    assert.equal(result.source, 'yulife-devops-shared-config');
  });
});

suite('carryOverComponents', () => {
  const group: ComponentSource = { name: 'Grp', path: 'group/all', type: 'group' };
  const entry = (overrides: Partial<CachedComponent>): CachedComponent =>
    dynamicComponent({ source: 'Grp', sourcePath: 'group/all/a', name: 'build', version: '1.0.0', ...overrides });

  test('returns the previous components of the source that the new listing lacks', () => {
    const previous = [entry({ name: 'build' }), entry({ name: 'lint' })];
    const result = carryOverComponents(previous, [entry({ name: 'build' })], group, [group]);
    assert.deepEqual(result.map(component => component.name), ['lint']);
  });

  test('matches on instance, path and name and ignores the version', () => {
    const previous = [entry({ version: '1.0.0' }), entry({ gitlabInstance: 'other.example', version: '1.0.0' })];
    const result = carryOverComponents(previous, [entry({ version: '2.0.0' })], group, [group]);
    assert.deepEqual(result.map(component => component.gitlabInstance), ['other.example']);
  });

  test('takes components named for the source or under it, for a group', () => {
    const previous = [entry({ source: 'Grp' }), entry({ source: 'Grp/sub', name: 'x' }), entry({ source: 'Grpx', name: 'y' }), entry({ source: 'Other', name: 'z' })];
    assert.deepEqual(carryOverComponents(previous, [], group, [group]).map(component => component.name), ['build', 'x']);
  });

  test('leaves a component to the source that has its exact name', () => {
    const nested: ComponentSource = { name: 'Grp/ci-lib', path: 'other/ci-lib' };
    const previous = [entry({ source: 'Grp/ci-lib', name: 'x' }), entry({ source: 'Grp/sub', name: 'y' })];
    assert.deepEqual(carryOverComponents(previous, [], group, [group, nested]).map(component => component.name), ['y']);
  });

  test('takes only an exact name for a project source', () => {
    const project: ComponentSource = { name: 'Solo', path: 'group/solo' };
    const previous = [entry({ source: 'Solo' }), entry({ source: 'Solo/sub', name: 'x' })];
    assert.deepEqual(carryOverComponents(previous, [], project, [project]).map(component => component.name), ['build']);
  });

  test('returns nothing when the source was not in the previous refresh unchanged', () => {
    const previous = [entry({})];
    assert.deepEqual(carryOverComponents(previous, [], group, []), []);
    assert.deepEqual(carryOverComponents(previous, [], group, [{ ...group, tagPattern: '{name}-{version}' }]), []);
  });
});

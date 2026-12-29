// @mocha
/**
 * The version pinned in the CLI README's component template: the release script that sets it, and the Renovate rule the
 * README gives people for it (#468).
 */

import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pinCliVersion } from '../../scripts/ci/pinCliVersion';

const readme = readFileSync(join(__dirname, '../../packages/cli/README.md'), 'utf8');

suite('pinCliVersion', () => {
  test('changes only the pinned version in the real README', () => {
    const pinned = pinCliVersion(readme, '9.8.7');
    const changed = pinned.split('\n').filter((line, index) => line !== readme.split('\n')[index]);
    assert.deepEqual(changed, ['      default: 9.8.7']);
  });

  test('refuses a README without the marked default, or with two', () => {
    assert.throws(() => pinCliVersion('default: 0.1.0', '9.8.7'), /found 0/);
    assert.throws(() => pinCliVersion(readme + readme, '9.8.7'), /found 2/);
  });

  test('refuses anything but a stable version', () => {
    for (const version of ['', '0.27', '0.27.0-beta.1', '$(id)']) {
      assert.throws(() => pinCliVersion(readme, version), /Expected a version/);
    }
  });

  test('runs in the stable release only, since npm\'s latest is never a beta', () => {
    const hooks = (file: string): string[] =>
      JSON.parse(readFileSync(join(__dirname, '../..', file), 'utf8')).hooks['after:bump'];
    assert.ok(hooks('.release-it.json').some((hook) => hook.includes('pinCliVersion.ts ${version}')));
    assert.ok(!hooks('.release-it.beta.json').some((hook) => hook.includes('pinCliVersion')));
  });

  test('the README\'s Renovate rule finds the pinned version', () => {
    const config = JSON.parse(/```json\n(\{\n {2}"customManagers"[\s\S]*?)\n```/.exec(readme)?.[1] ?? '');
    const [manager] = config.customManagers;
    const match = new RegExp(manager.matchStrings[0]).exec(readme);
    assert.equal(match?.groups?.datasource, 'npm');
    assert.equal(match?.groups?.depName, 'gitlab-ci-check');
    assert.match(match?.groups?.currentValue ?? '', /^\d+\.\d+\.\d+$/);
    assert.ok(new RegExp(manager.managerFilePatterns[0].slice(1, -1)).test('templates/gitlab-ci-check.yml'));
  });
});

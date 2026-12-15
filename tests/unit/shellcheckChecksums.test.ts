// @mocha
/**
 * The maintainer script that prints DEFAULT_SHELLCHECK_CHECKSUMS entries from a release's GitHub digests.
 */

import * as assert from 'node:assert/strict';
import { BUILDS, checksumEntries, type ReleaseAsset } from '../../scripts/get-shell-check-checksums';
import { DEFAULT_SHELLCHECK_CHECKSUMS } from '../../src/core/shellcheck/install';

const VERSION = 'v9.9.9';
const digest = (n: number) => n.toString(16).repeat(64);

suite('shellcheckChecksums', () => {
  test('covers the builds the built-in table has', () => {
    assert.deepEqual([...BUILDS].sort(), Object.keys(DEFAULT_SHELLCHECK_CHECKSUMS).sort());
  });

  test('prints one table entry per build, from its .tar.gz digest', () => {
    const assets: ReleaseAsset[] = BUILDS.flatMap((build, i) => [
      { name: `shellcheck-${VERSION}.${build}.tar.gz`, digest: `sha256:${digest(i + 1)}` },
      { name: `shellcheck-${VERSION}.${build}.tar.xz`, digest: `sha256:${'f'.repeat(64)}` },
    ]);
    assert.deepEqual(
      checksumEntries(VERSION, assets),
      BUILDS.map((build, i) => `  '${build}': '${digest(i + 1)}',`),
    );
  });

  test('fails when a build is missing or has no digest', () => {
    const complete: ReleaseAsset[] = BUILDS.map((build) => ({ name: `shellcheck-${VERSION}.${build}.tar.gz`, digest: `sha256:${digest(1)}` }));
    assert.throws(() => checksumEntries(VERSION, complete.slice(1)), /has no SHA-256 digest on GitHub/);
    assert.throws(() => checksumEntries(VERSION, complete.map((asset, i) => (i === 0 ? { ...asset, digest: null } : asset))), /has no SHA-256 digest/);
  });
});

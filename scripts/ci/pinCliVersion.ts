/**
 * Sets the `gitlab-ci-check` version the component template in packages/cli/README.md defaults to. The stable
 * release-it config runs it after the version bump, so people who copy the template start on the current release.
 *
 * Usage: node --import tsx scripts/ci/pinCliVersion.ts <version>
 */

import { readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';

const README = path.join(__dirname, '../../packages/cli/README.md');
/** The Renovate comment marks the line, so the release and Renovate agree on which version they update. */
const PIN = /(# renovate: datasource=npm depName=gitlab-ci-check\n\s+default: )\S+/g;

/**
 * @param readme - The README's text.
 * @param version - Stable version to pin.
 * @returns The README with the template's default set to `version`.
 * @throws {Error} When `version` isn't a stable version, or the README doesn't have exactly one marked default.
 */
export function pinCliVersion(readme: string, version: string): string {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Expected a version such as 0.26.0, got '${version}'`);
  const found = readme.match(PIN)?.length ?? 0;
  if (found !== 1) throw new Error(`Expected one marked gitlab-ci-check default in the README, found ${found}`);
  return readme.replace(PIN, (_match, before: string) => before + version);
}

if (require.main === module) {
  writeFileSync(README, pinCliVersion(readFileSync(README, 'utf8'), process.argv[2] ?? ''));
}

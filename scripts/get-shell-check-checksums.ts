/**
 * Prints the DEFAULT_SHELLCHECK_CHECKSUMS entries for a ShellCheck release, from the SHA-256 GitHub records for each
 * release file. Run it when bumping DEFAULT_SHELLCHECK_VERSION and paste the output into the table.
 *
 *   npm run shellcheck:checksums -- v0.13.0
 */

import { shellcheckBuild } from '../src/core/shellcheck/install';

const RELEASES_API = 'https://api.github.com/repos/koalaman/shellcheck/releases/tags';
const PLATFORMS: NodeJS.Platform[] = ['darwin', 'linux'];
const ARCHES = ['arm64', 'x64'];
const DIGEST_PREFIX = 'sha256:';

/** Every build `--install-shellcheck` can download. */
export const BUILDS = PLATFORMS.flatMap((platform) => ARCHES.map((arch) => shellcheckBuild(platform, arch)));

export interface ReleaseAsset {
  name: string;
  digest: string | null;
}

/**
 * Tells whether a value is a GitHub release with its assets.
 *
 * @param value - Parsed JSON from the releases API.
 * @returns `true` when it has an `assets` list of named files.
 */
function isRelease(value: unknown): value is { assets: ReleaseAsset[] } {
  if (typeof value !== 'object' || value === null || !('assets' in value) || !Array.isArray(value.assets)) return false;
  return value.assets.every(
    (asset: unknown) =>
      typeof asset === 'object' &&
      asset !== null &&
      'name' in asset &&
      typeof asset.name === 'string' &&
      'digest' in asset &&
      (asset.digest === null || typeof asset.digest === 'string'),
  );
}

/**
 * Builds the table entries for a release.
 *
 * @param version - Release tag, such as `v0.12.0`.
 * @param assets - The release's files.
 * @returns One `'<build>': '<sha256>',` line per build.
 * @throws {Error} When a build's `.tar.gz` is missing or has no SHA-256 digest.
 */
export function checksumEntries(version: string, assets: readonly ReleaseAsset[]): string[] {
  return BUILDS.map((build) => {
    const name = `shellcheck-${version}.${build}.tar.gz`;
    const digest = assets.find((asset) => asset.name === name)?.digest;
    if (!digest?.startsWith(DIGEST_PREFIX)) throw new Error(`${name} has no SHA-256 digest on GitHub.`);
    return `  '${build}': '${digest.slice(DIGEST_PREFIX.length)}',`;
  });
}

/**
 * Fetches a release and prints its table entries.
 *
 * @param argv - The command-line arguments: the release tag.
 * @returns The exit code.
 */
export async function main(argv: readonly string[]): Promise<number> {
  const [version, ...extra] = argv;
  if (!version || extra.length > 0 || !/^v\d+\.\d+\.\d+$/.test(version)) {
    process.stderr.write('Usage: npm run shellcheck:checksums -- <version>, such as v0.12.0\n');
    return 2;
  }
  const response = await fetch(`${RELEASES_API}/${version}`, { headers: { accept: 'application/vnd.github+json' } });
  if (!response.ok) {
    process.stderr.write(`GitHub answered HTTP ${response.status} for ShellCheck ${version}.\n`);
    return 1;
  }
  const release: unknown = await response.json();
  if (!isRelease(release)) {
    process.stderr.write(`GitHub's answer for ShellCheck ${version} has no release files.\n`);
    return 1;
  }
  process.stdout.write(`${checksumEntries(version, release.assets).join('\n')}\n`);
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => (process.exitCode = code),
    (error: unknown) => {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}

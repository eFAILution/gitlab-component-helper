/**
 * Download a ShellCheck release from GitHub into a cache directory, check its SHA-256, and unpack the binary. Used by
 * the CLI's `--install-shellcheck`, so a CI job needs no ShellCheck in its image.
 */

import { createHash, randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { gunzipSync } from 'node:zlib';

export const DEFAULT_SHELLCHECK_VERSION = 'v0.12.0';

/** A ShellCheck build `--install-shellcheck` can download, named as its release files are. */
export type ShellcheckBuild = 'darwin.aarch64' | 'darwin.x86_64' | 'linux.aarch64' | 'linux.x86_64';

// The SHA-256 GitHub records for each build of DEFAULT_SHELLCHECK_VERSION. Update them with the version: run
// `npm run shellcheck:checksums -- <version>` and paste its output here.
export const DEFAULT_SHELLCHECK_CHECKSUMS: Readonly<Record<ShellcheckBuild, string>> = {
  'darwin.aarch64': 'c014f7e5f766d68c9ce6f2cd322f8c2b7e531dc7ad7f008b30ec76b6d606a307',
  'darwin.x86_64': '5d7d970bb3b1f4bbc085bb832931732628969873df9e13678cd0204ab540fc65',
  'linux.aarch64': '67c620344c90f87fe229844d537bc45499c9e6bb93efeb136d0ccf05b6f51aed',
  'linux.x86_64': '11b3672390576d2dc9d7172d52d51a90f917100b07e0f840a1a96bcc6bc9294e',
};

const RELEASE_URL = 'https://github.com/koalaman/shellcheck/releases/download';

const ATTEMPTS = 3;
const ATTEMPT_TIMEOUT_MS = 60_000;
const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);
const TAR_BLOCK = 512;

/** ShellCheck couldn't be downloaded, verified or unpacked. */
export class ShellcheckInstallError extends Error {}

export interface InstallShellcheckOptions {
  /** Release tag, such as `v0.12.0`. */
  version: string;
  /** Expected SHA-256 of the archive. Defaults to the built-in one for `DEFAULT_SHELLCHECK_VERSION`. */
  checksum?: string;
  /** Directory the archive and binary are kept in. */
  cacheDir: string;
  platform?: NodeJS.Platform;
  arch?: string;
  /** Where releases are downloaded from; tests point it at a local server. */
  baseUrl?: string;
  /** Wait before the first retry, doubled for each one after. */
  retryDelayMs?: number;
}

/**
 * Names the ShellCheck build for a platform, as its release files do.
 *
 * @param platform - `process.platform`.
 * @param arch - `process.arch`.
 * @returns The build name, such as `linux.x86_64`.
 * @throws {ShellcheckInstallError} When ShellCheck publishes no `.tar.gz` build for the platform.
 */
export function shellcheckBuild(platform: NodeJS.Platform, arch: string): ShellcheckBuild {
  const os = platform === 'linux' || platform === 'darwin' ? platform : undefined;
  const cpu = arch === 'x64' ? 'x86_64' : arch === 'arm64' ? 'aarch64' : undefined;
  if (!os || !cpu) {
    throw new ShellcheckInstallError(`--install-shellcheck has no ShellCheck build for ${platform}-${arch}; use --shellcheck-path.`);
  }
  return `${os}.${cpu}`;
}

/**
 * Hashes bytes with SHA-256.
 *
 * @param bytes - The data.
 * @returns The hex digest.
 */
function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Waits.
 *
 * @param ms - How long.
 * @returns A promise that resolves after `ms`.
 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Downloads a file, retrying network errors, rate limits and server errors.
 *
 * @param url - File to download.
 * @param retryDelayMs - Wait before the first retry, doubled for each one after.
 * @returns The file's bytes.
 * @throws {ShellcheckInstallError} When every attempt fails, or the server answers with another error status.
 */
async function download(url: string, retryDelayMs: number): Promise<Buffer> {
  let failure = '';
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (attempt > 1) await delay(retryDelayMs * 2 ** (attempt - 2));
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS) });
      if (response.ok) return Buffer.from(await response.arrayBuffer());
      failure = `HTTP ${response.status}`;
      if (!RETRY_STATUSES.has(response.status)) break;
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    }
  }
  throw new ShellcheckInstallError(`Downloading ${url} failed: ${failure}`);
}

/**
 * Reads a NUL-terminated string field of a tar header.
 *
 * @param header - A 512-byte header block.
 * @param start - Field offset.
 * @param length - Field length.
 * @returns The field's text.
 */
function field(header: Buffer, start: number, length: number): string {
  const bytes = header.subarray(start, start + length);
  const end = bytes.indexOf(0);
  return bytes.subarray(0, end === -1 ? length : end).toString('utf8');
}

/**
 * Finds the `shellcheck` binary in a release archive.
 *
 * @param archive - The `.tar.gz` bytes.
 * @returns The binary's bytes.
 * @throws {ShellcheckInstallError} When the archive isn't gzip, or holds no `shellcheck` file.
 */
function extractBinary(archive: Buffer): Buffer {
  let tar: Buffer;
  try {
    tar = gunzipSync(archive);
  } catch {
    throw new ShellcheckInstallError('The ShellCheck download is not a gzip archive.');
  }
  for (let offset = 0; offset + TAR_BLOCK <= tar.length; ) {
    const header = tar.subarray(offset, offset + TAR_BLOCK);
    const name = field(header, 0, 100);
    if (!name) break;
    const size = parseInt(field(header, 124, 12).trim() || '0', 8);
    const type = field(header, 156, 1);
    const prefix = field(header, 345, 155);
    const data = offset + TAR_BLOCK;
    if ((type === '0' || type === '') && path.posix.basename(prefix ? `${prefix}/${name}` : name) === 'shellcheck') {
      return tar.subarray(data, data + size);
    }
    offset = data + Math.ceil(size / TAR_BLOCK) * TAR_BLOCK;
  }
  throw new ShellcheckInstallError('The ShellCheck download has no shellcheck binary.');
}

/**
 * Writes a file through a unique temporary name, so neither a crash nor a concurrent writer leaves half a file at
 * `file`.
 *
 * @param file - Destination.
 * @param bytes - Contents.
 * @param mode - File mode.
 */
async function writeAtomic(file: string, bytes: Buffer, mode: number): Promise<void> {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, bytes, { mode });
    await chmod(temporary, mode);
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

/**
 * Reads a cached archive.
 *
 * @param file - Archive path.
 * @returns Its bytes, or `undefined` when it isn't there.
 */
async function readCached(file: string): Promise<Buffer | undefined> {
  try {
    return await readFile(file);
  } catch {
    return undefined;
  }
}

/**
 * Makes a ShellCheck release ready to run. The archive is kept in the cache and checked on every run, so a tampered
 * or broken cache is downloaded again rather than trusted; the binary is unpacked from it each time.
 *
 * @param options - Version, checksum and cache directory.
 * @returns The path of the unpacked binary.
 * @throws {ShellcheckInstallError} When the platform has no build, there's no checksum for the version, the download
 * fails, or the checksum doesn't match.
 */
export async function installShellcheck(options: InstallShellcheckOptions): Promise<string> {
  const build = shellcheckBuild(options.platform ?? process.platform, options.arch ?? process.arch);
  const archiveName = `shellcheck-${options.version}.${build}.tar.gz`;
  const builtIn = options.version === DEFAULT_SHELLCHECK_VERSION ? DEFAULT_SHELLCHECK_CHECKSUMS[build] : undefined;
  const expected = options.checksum?.toLowerCase() ?? builtIn;
  if (!expected) {
    throw new ShellcheckInstallError(`ShellCheck ${options.version} needs --shellcheck-checksum; only ${DEFAULT_SHELLCHECK_VERSION} has built-in checksums.`);
  }
  const dir = path.join(options.cacheDir, 'shellcheck', options.version, build);
  const archiveFile = path.join(dir, archiveName);
  await mkdir(dir, { recursive: true });

  let archive = await readCached(archiveFile);
  if (!archive || sha256(archive) !== expected) {
    archive = await download(`${options.baseUrl ?? RELEASE_URL}/${options.version}/${archiveName}`, options.retryDelayMs ?? 1000);
    const actual = sha256(archive);
    if (actual !== expected) {
      throw new ShellcheckInstallError(`${archiveName} has SHA-256 ${actual}, expected ${expected}.`);
    }
    await writeAtomic(archiveFile, archive, 0o644);
  }

  // The rename replaces the binary in one step, so a concurrent run keeps the copy it already started.
  const binary = path.join(dir, 'shellcheck');
  await writeAtomic(binary, extractBinary(archive), 0o755);
  return binary;
}

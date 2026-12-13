// @mocha
/**
 * Installing ShellCheck from a local server that serves release archives: unpacking, checksums, the archive cache,
 * retries, and platforms without a build.
 */

import * as assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_SHELLCHECK_CHECKSUMS,
  DEFAULT_SHELLCHECK_VERSION,
  installShellcheck,
  shellcheckBuild,
  ShellcheckInstallError,
  type ShellcheckBuild,
} from '../../src/core/shellcheck/install';

const VERSION = 'v9.9.9';
const BUILD: ShellcheckBuild = 'linux.x86_64';
const ARCHIVE = `shellcheck-${VERSION}.${BUILD}.tar.gz`;
// The fake archive is served for the default version too, so its built-in checksum is checked against it.
const SERVED = [`/${VERSION}/${ARCHIVE}`, `/${DEFAULT_SHELLCHECK_VERSION}/shellcheck-${DEFAULT_SHELLCHECK_VERSION}.${BUILD}.tar.gz`];

suite('installShellcheck', function () {
  if (process.platform === 'win32') return;
  const base = mkdtempSync(join(tmpdir(), 'gch-shellcheck-install-'));
  let archive: Buffer;
  let checksum: string;
  let server: Server;
  let baseUrl: string;
  let requests: string[];
  // Statuses to answer with before serving the archive.
  let failures: number[];

  suiteSetup(async () => {
    const release = join(base, 'release', `shellcheck-${VERSION}`);
    mkdirSync(release, { recursive: true });
    writeFileSync(join(release, 'README.txt'), 'readme\n');
    writeFileSync(join(release, 'shellcheck'), '#!/bin/sh\necho fake-shellcheck\n', { mode: 0o755 });
    execFileSync('tar', ['-czf', join(base, ARCHIVE), '-C', join(base, 'release'), `shellcheck-${VERSION}`]);
    archive = readFileSync(join(base, ARCHIVE));
    checksum = createHash('sha256').update(archive).digest('hex');

    server = createServer((request, response) => {
      requests.push(request.url ?? '');
      const status = failures.shift();
      if (status) {
        response.writeHead(status).end();
      } else if (SERVED.includes(request.url ?? '')) {
        response.writeHead(200).end(archive);
      } else {
        response.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address: AddressInfo | string | null = server.address();
    assert.ok(address && typeof address === 'object');
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  suiteTeardown(() => {
    server.close();
    rmSync(base, { recursive: true, force: true });
  });

  let cacheDir: string;
  setup(() => {
    cacheDir = mkdtempSync(join(base, 'cache-'));
    requests = [];
    failures = [];
  });

  const install = (overrides: { version?: string; checksum?: string } = {}) =>
    installShellcheck({
      version: VERSION,
      checksum,
      cacheDir,
      platform: 'linux',
      arch: 'x64',
      baseUrl,
      retryDelayMs: 0,
      ...overrides,
    });

  test('downloads, verifies and unpacks a runnable binary into the cache', async () => {
    const binary = await install();
    assert.equal(binary, join(cacheDir, 'shellcheck', VERSION, BUILD, 'shellcheck'));
    assert.equal(spawnSync(binary, { encoding: 'utf8' }).stdout, 'fake-shellcheck\n');
  });

  test('a later run uses the cached archive', async () => {
    await install();
    await install();
    assert.equal(requests.length, 1);
  });

  test('a cached archive that no longer matches the checksum is downloaded again', async () => {
    await install();
    writeFileSync(join(cacheDir, 'shellcheck', VERSION, BUILD, ARCHIVE), 'tampered');
    await install();
    assert.equal(requests.length, 2);
  });

  test('a checksum mismatch fails and leaves no binary', async () => {
    await assert.rejects(install({ checksum: '0'.repeat(64) }), (error) => {
      assert.ok(error instanceof ShellcheckInstallError);
      assert.match(error.message, /has SHA-256 [0-9a-f]{64}, expected 0{64}/);
      return true;
    });
    assert.throws(() => readFileSync(join(cacheDir, 'shellcheck', VERSION, BUILD, 'shellcheck')));
  });

  test('without a checksum, the default version is checked against its built-in one', async () => {
    const pinned = DEFAULT_SHELLCHECK_CHECKSUMS[BUILD];
    await assert.rejects(install({ version: DEFAULT_SHELLCHECK_VERSION, checksum: undefined }), (error) => {
      assert.ok(error instanceof ShellcheckInstallError);
      assert.ok(error.message.endsWith(`expected ${pinned}.`));
      return true;
    });
    assert.equal(requests.length, 1);
  });

  test('without a checksum, any other version is refused before downloading', async () => {
    await assert.rejects(install({ checksum: undefined }), /ShellCheck v9\.9\.9 needs --shellcheck-checksum/);
    assert.equal(requests.length, 0);
  });

  test('every built-in checksum is a SHA-256 digest', () => {
    for (const checksum of Object.values(DEFAULT_SHELLCHECK_CHECKSUMS)) assert.match(checksum, /^[0-9a-f]{64}$/);
  });

  test('server errors are retried; other errors are not', async () => {
    failures = [503, 429];
    await install();
    assert.equal(requests.length, 3);

    requests = [];
    await assert.rejects(install({ version: 'v0.0.0' }), /failed: HTTP 404/);
    assert.equal(requests.length, 1);
  });

  test('build names, and platforms without one', () => {
    assert.equal(shellcheckBuild('linux', 'x64'), 'linux.x86_64');
    assert.equal(shellcheckBuild('linux', 'arm64'), 'linux.aarch64');
    assert.equal(shellcheckBuild('darwin', 'arm64'), 'darwin.aarch64');
    assert.throws(() => shellcheckBuild('win32', 'x64'), ShellcheckInstallError);
    assert.throws(() => shellcheckBuild('linux', 'ia32'), ShellcheckInstallError);
  });
});

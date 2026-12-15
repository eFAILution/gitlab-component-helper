// @mocha
/**
 * The `gitlab-component-helper` npm package published from `packages/mcp`: its manifest, and the bundle it ships run as
 * a process.
 */

import * as assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, normalize } from 'node:path';
import * as esbuild from 'esbuild';
import { REPO_ROOT, startServer } from './support/mcpProcess';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { npmMcpConfig } = require('../../esbuild.mcp.js');

const readManifest = (dir: string) => JSON.parse(readFileSync(join(REPO_ROOT, dir, 'package.json'), 'utf8'));

suite('npm MCP package', function () {
  this.timeout(60_000);
  const manifest = readManifest('packages/mcp');

  test('is named gitlab-component-helper and follows the extension version', () => {
    assert.equal(manifest.name, 'gitlab-component-helper');
    assert.equal(manifest.version, readManifest('.').version);
  });

  test('has no dependencies, since npx users cannot pin transitive ones', () => {
    for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies']) {
      assert.equal(manifest[field], undefined, `${field} must not be set`);
    }
  });

  test('its bin points at a file inside files', () => {
    const target = normalize(manifest.bin['gitlab-component-helper']);
    assert.ok(manifest.files.includes(dirname(target)), `${target} is not under an entry of files`);
    assert.deepEqual(manifest.files, ['dist', 'README.md', 'LICENSE']);
  });

  test('requires Node 22 and is findable as an MCP server', () => {
    assert.equal(manifest.engines.node, '>=22.0.0');
    for (const keyword of ['mcp', 'model-context-protocol', 'gitlab', 'ci']) {
      assert.ok(manifest.keywords.includes(keyword), `missing keyword ${keyword}`);
    }
  });

  test('the bundle starts and lists the tools', async function () {
    if (process.platform === 'win32') return this.skip();
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'gch-npm-mcp-')));
    const outfile = join(base, 'dist', 'server.js');
    await esbuild.build({ ...npmMcpConfig({ outfile }), absWorkingDir: REPO_ROOT });
    const server = startServer(outfile, ['--root', base]);
    try {
      await server.request('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'npm-mcp-test', version: '0.0.0' },
      });
      server.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
      const tools = (await server.request('tools/list')).result as { tools: { name: string }[] };
      assert.ok(tools.tools.some((tool) => tool.name === 'search_components'));
    } finally {
      await server.stop();
      rmSync(base, { recursive: true, force: true });
    }
  });
});

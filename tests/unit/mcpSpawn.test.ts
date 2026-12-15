// @mocha
/**
 * Builds the MCP server bundle and talks to it over real stdio, the way an MCP client launches it.
 */

import * as assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as esbuild from 'esbuild';
import { buildBundle, REPO_ROOT, startServer } from './support/mcpProcess';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { noVscodePlugin } = require('../../esbuild.mcp.js');
const BUILD_TIMEOUT_MS = 30000;

suite('MCP server bundle', function () {
  this.timeout(BUILD_TIMEOUT_MS);
  const dir = mkdtempSync(join(tmpdir(), 'gch-mcp-'));
  let bundle: string;

  suiteSetup(async () => {
    bundle = await buildBundle(dir);
  });
  suiteTeardown(() => rmSync(dir, { recursive: true, force: true }));

  test('answers initialize, tools/list, and ping over stdio, then exits cleanly when stdin closes', async () => {
    const server = startServer(bundle);
    let stdoutNoise = '';

    const init = await server.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    server.child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    const list = await server.request('tools/list');
    const ping = await server.request('ping');
    server.child.stdout.on('data', (chunk: string) => {
      stdoutNoise += chunk;
    });

    assert.equal((init.result as Record<string, unknown>).protocolVersion, '2025-06-18');
    const names = ((list.result as { tools: Array<{ name: string }> }).tools).map((tool) => tool.name);
    assert.deepStrictEqual(names, ['validate_ci_file', 'get_component_spec', 'check_component_versions', 'list_component_usages', 'list_component_versions', 'search_components', 'draft_component_include']);
    assert.deepStrictEqual(ping.result, {});
    assert.equal(await server.stop(), 0);
    assert.equal(stdoutNoise, '');
  });

  test('get_component_spec refuses a host outside the allowlist without contacting it', async () => {
    const server = startServer(bundle, ['--cache-dir', join(dir, 'cache')]);
    await server.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    const response = await server.request('tools/call', { name: 'get_component_spec', arguments: { component: 'evil.example/group/proj/deploy@1.0.0' } });
    const result = response.result as { isError?: boolean; content: Array<{ text: string }> };

    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /doesn't contact evil\.example/);
    assert.equal(await server.stop(), 0);
  });

  test('validate_ci_file runs end to end over the fixtures', async () => {
    const server = startServer(bundle, ['--root', join(REPO_ROOT, 'tests', 'fixtures'), '--cache-dir', join(dir, 'cache')]);
    const init = await server.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    const response = await server.request('tools/call', {
      name: 'validate_ci_file',
      arguments: { path: 'local-include/.gitlab-ci.yml', checks: ['inputs', 'local-includes'] },
    });
    const result = response.result as { structuredContent: { findings: Array<{ code: string }>; summary: { filesChecked: number } } };

    assert.match(String((init.result as Record<string, unknown>).instructions), /validate_ci_file first/);
    assert.deepStrictEqual(result.structuredContent.findings.map((finding) => finding.code), [
      'unknown-input',
      'missing-required-input',
      'local-include-not-found',
    ]);
    assert.equal(result.structuredContent.summary.filesChecked, 1);
    assert.equal(await server.stop(), 0);
  });

  test('advertises the setup_ci prompt, and the search and draft tools in its instructions', async () => {
    const server = startServer(bundle, ['--cache-dir', join(dir, 'cache')]);
    const init = await server.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    const prompts = await server.request('prompts/list');

    const instructions = String((init.result as Record<string, unknown>).instructions);
    assert.match(instructions, /search_components/);
    assert.match(instructions, /draft_component_include/);
    assert.deepStrictEqual(((prompts.result as { prompts: Array<{ name: string }> }).prompts).map((prompt) => prompt.name), ['setup_ci']);
    assert.equal(await server.stop(), 0);
  });

  test('exits cleanly when the client stops reading (EPIPE)', async () => {
    const server = startServer(bundle, ['--cache-dir', join(dir, 'cache')]);
    server.child.stdout.destroy();
    for (let index = 0; index < 20; index++) server.child.stdin.write('{"jsonrpc":"2.0","id":1,"method":"ping"}\n');
    const code = await new Promise<number | null>((resolveExit) => server.child.on('exit', resolveExit));

    assert.equal(code, 0, server.stderr());
  });

  test('the build fails on a vscode import', async () => {
    await assert.rejects(
      esbuild.build({
        stdin: { contents: "import * as vscode from 'vscode'; console.error(vscode);", resolveDir: REPO_ROOT, loader: 'ts' },
        bundle: true,
        write: false,
        platform: 'node',
        logLevel: 'silent',
        plugins: [noVscodePlugin],
      }),
      /must not import vscode/
    );
  });
});

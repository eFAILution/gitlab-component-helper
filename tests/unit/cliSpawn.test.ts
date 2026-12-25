// @mocha
/**
 * The built `gitlab-ci-check` bundle run as a process over a temporary repository, with no network: exit codes,
 * stylish and Code Quality output, and tokens kept out of child processes and output.
 */

import * as assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as esbuild from 'esbuild';
import { REPO_ROOT } from './support/mcpProcess';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { cliConfig } = require('../../esbuild.mcp.js');

const TOKEN = 'glpat-cli-spawn-test-0000';

suite('CLI bundle', function () {
  this.timeout(60_000);
  if (process.platform === 'win32') return;
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'gch-cli-spawn-')));
  const repo = join(base, 'repo');
  const bundle = join(base, 'cli.js');
  const shellcheck = join(base, 'shellcheck');
  const childEnv = join(base, 'child-env.txt');

  suiteSetup(async () => {
    mkdirSync(join(repo, 'templates'), { recursive: true });
    writeFileSync(join(repo, 'templates', 'deploy.yml'), 'spec:\n  inputs:\n    region:\n---\ndeploy:\n  script: echo\n');
    writeFileSync(join(repo, '.gitlab-ci.yml'), [
      'include:',
      '  - local: templates/deploy.yml',
      '    inputs:',
      '      regoin: eu',
      'job:',
      '  script:',
      '    - echo $missing_value',
      '',
    ].join('\n'));
    writeFileSync(join(repo, 'clean.gitlab-ci.yml'), 'job:\n  script:\n    - echo hello\n');
    writeFileSync(shellcheck, [
      '#!/bin/sh',
      `env > '${childEnv}'`,
      'input=$(cat)',
      'case "$input" in',
      `  *missing_value*) echo '{"comments":[{"line":1,"endLine":1,"column":6,"endColumn":20,"level":"warning","code":2154,"message":"missing_value is referenced but not assigned."}]}'; exit 1 ;;`,
      'esac',
      `echo '{"comments":[]}'`,
      '',
    ].join('\n'));
    chmodSync(shellcheck, 0o755);
    await esbuild.build({ ...cliConfig({ outfile: bundle }), absWorkingDir: REPO_ROOT });
  });

  suiteTeardown(() => rmSync(base, { recursive: true, force: true }));

  const run = (args: string[], env: NodeJS.ProcessEnv = {}) => {
    const result = spawnSync(process.execPath, [bundle, '--root', repo, '--checks', 'local-includes,scripts', '--shellcheck-path', shellcheck, ...args], {
      cwd: base,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: base, XDG_CACHE_HOME: join(base, 'cache'), ...env },
    });
    return { code: result.status, stdout: result.stdout, stderr: result.stderr };
  };

  test('the bundle needs only Node built-ins, and the package declares no dependencies', () => {
    const required = [...readFileSync(bundle, 'utf8').matchAll(/require\("([^"]+)"\)/g)].map((match) => match[1]);
    const external = required.filter((name) => !builtinModules.includes(name.replace(/^node:/, '')));
    assert.deepEqual([...new Set(external)], []);

    const manifest: unknown = JSON.parse(readFileSync(join(REPO_ROOT, 'packages', 'cli', 'package.json'), 'utf8'));
    assert.ok(typeof manifest === 'object' && manifest !== null);
    for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies', 'bundleDependencies']) {
      assert.ok(!(field in manifest), `packages/cli/package.json has no ${field}`);
    }
  });

  test('reports findings in the stylish layout and exits 1 on an error', () => {
    const { code, stdout } = run(['--no-color']);
    assert.equal(stdout, [
      '',
      '.gitlab-ci.yml',
      "  2:1   error    Missing required input 'region' for local include 'deploy.yml'.                missing-required-input",
      "  4:7   warning  Unknown input 'regoin' for local include 'deploy.yml'. Did you mean 'region'?  unknown-input",
      '  7:12  warning  missing_value is referenced but not assigned.                                  SC2154',
      '',
      '✖ 3 problems (1 error, 2 warnings, 0 info)',
      '',
    ].join('\n'));
    assert.equal(code, 1);
  });

  test('a clean file prints nothing and exits 0', () => {
    const { code, stdout } = run(['clean.gitlab-ci.yml']);
    assert.equal(stdout, '');
    assert.equal(code, 0);
  });

  test('--fail-on decides which findings fail the run', () => {
    assert.equal(run(['--checks', 'scripts']).code, 0);
    assert.equal(run(['--checks', 'scripts', '--fail-on', 'warning']).code, 1);
  });

  test('writes a Code Quality report to a file, alongside the stylish output', () => {
    const report = join(base, 'reports', 'gl-code-quality-report.json');
    const { stdout } = run(['--no-color', '--code-quality-output-file', report]);
    assert.match(stdout, /✖ 3 problems/);
    assert.ok(existsSync(report));
    const issues = JSON.parse(readFileSync(report, 'utf8'));
    assert.deepEqual(issues.map((issue: { check_name: string }) => issue.check_name), ['missing-required-input', 'unknown-input', 'SC2154']);
  });

  test('absolute paths outside --root are checked from their own project, with absolute paths in the output', () => {
    const other = join(base, 'other');
    mkdirSync(join(other, '.git'), { recursive: true });
    mkdirSync(join(other, 'ci'));
    writeFileSync(join(other, 'ci', 'build.yml'), 'include:\n  - local: ci/missing.yml\n');
    const { code, stdout } = run(['--no-color', '--checks', 'local-includes', `${other}/ci/*.yml`]);
    assert.equal(code, 0);
    assert.equal(stdout.split('\n')[1], `${other}/ci/build.yml`);
    assert.match(stdout, /Unable to resolve local include 'ci\/missing\.yml'/);
  });

  test('relative paths that leave --root are checked from their own project', () => {
    const sibling = join(base, 'sibling');
    mkdirSync(join(sibling, '.git'), { recursive: true });
    mkdirSync(join(sibling, 'ci'));
    writeFileSync(join(sibling, 'ci', 'build.yml'), 'include:\n  - local: ci/missing.yml\n');
    const { code, stdout, stderr } = run(['--no-color', '--checks', 'local-includes', '../sibling/ci/build.yml', '../sibling/ci/*.yml']);
    assert.equal(stderr, '');
    assert.equal(code, 0);
    assert.equal(stdout.split('\n')[1], `${sibling}/ci/build.yml`);
    assert.match(stdout, /Unable to resolve local include 'ci\/missing\.yml'/);
  });

  test('Code Quality paths are relative to the repository, not --root', () => {
    const project = join(base, 'monorepo', 'service');
    mkdirSync(join(base, 'monorepo', '.git'), { recursive: true });
    mkdirSync(project);
    writeFileSync(join(project, '.gitlab-ci.yml'), 'include:\n  - local: ci/missing.yml\n');
    const report = join(base, 'monorepo-report.json');
    const { stdout } = run(['--no-color', '--root', project, '--checks', 'local-includes', '--code-quality-output-file', report]);
    assert.equal(stdout.split('\n')[1], '.gitlab-ci.yml');
    const issues = JSON.parse(readFileSync(report, 'utf8'));
    assert.deepEqual(issues.map((issue: { location: { path: string } }) => issue.location.path), ['service/.gitlab-ci.yml']);
  });

  test('--strict exits 4 when a check could not run in full, and findings still exit 1', () => {
    const project = join(base, 'strict');
    mkdirSync(project);
    writeFileSync(join(project, '.gitlab-ci.yml'), 'include:\n  - component: untrusted.example/group/project/deploy@1.0.0\n');
    const args = ['--root', project, '--checks', 'inputs'];
    const lenient = run(args);
    assert.equal(lenient.code, 0);
    assert.match(lenient.stderr, /Not contacted: untrusted\.example/);
    assert.equal(run([...args, '--strict']).code, 4);
    assert.equal(run([...args, '--strict', '--fail-on', 'warning']).code, 1);
  });

  test('a file that cannot be read exits 3', function () {
    if (process.getuid?.() === 0) this.skip();
    const project = join(base, 'unreadable');
    mkdirSync(project);
    const file = join(project, '.gitlab-ci.yml');
    writeFileSync(file, 'job:\n  script: echo\n');
    chmodSync(file, 0o000);
    try {
      const { code, stderr } = run(['--root', project, '--checks', 'local-includes']);
      assert.match(stderr, /Could not read: \.gitlab-ci\.yml/);
      assert.equal(code, 3);
    } finally {
      chmodSync(file, 0o644);
    }
  });

  test('a pattern that matches nothing is a usage error', () => {
    const { code, stderr } = run(['missing/**/*.yml']);
    assert.equal(code, 2);
    assert.match(stderr, /No files matching 'missing\/\*\*\/\*\.yml' were found\./);
  });

  test('options commander rejects are usage errors; --help and --version exit 0', () => {
    const rejected = run(['--fail-on', 'critical']);
    assert.equal(rejected.code, 2);
    assert.match(rejected.stderr, /argument 'critical' is invalid/);
    assert.equal(run(['--help']).code, 0);
    assert.equal(run(['--version']).code, 0);
  });

  test('a ShellCheck version without a built-in checksum needs --shellcheck-checksum', () => {
    // Not run(): it passes --shellcheck-path, which --shellcheck-version conflicts with.
    const result = spawnSync(process.execPath, [bundle, '--root', repo, '--shellcheck-version', 'v0.11.0'], {
      cwd: base,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: base, XDG_CACHE_HOME: join(base, 'cache') },
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /--shellcheck-version v0\.11\.0 needs --shellcheck-checksum/);
  });

  test('a missing ShellCheck is a usage error when scripts is asked for', () => {
    const { code, stderr } = run(['--shellcheck-path', join(base, 'absent')]);
    assert.equal(code, 2);
    assert.match(stderr, /ShellCheck not found/);
  });

  test('tokens are not passed to ShellCheck and never printed', () => {
    const { stdout, stderr } = run(['--log-level', 'DEBUG'], { GITLAB_TOKEN: TOKEN, GCH_TOKEN_GITLAB_COM: TOKEN, GCH_TOKENS_JSON: `{"gitlab.com":"${TOKEN}"}` });
    const env = readFileSync(childEnv, 'utf8');
    assert.doesNotMatch(env, /GITLAB_TOKEN|GCH_TOKEN/);
    assert.ok(!`${stdout}${stderr}${env}`.includes(TOKEN));
  });

  test('prints the update notice on stderr after the results, without changing the exit code', () => {
    // Stands in for a terminal and for npm, since a spawned process has neither.
    const preload = join(base, 'terminal.js');
    writeFileSync(preload, [
      'process.stdout.isTTY = process.stderr.isTTY = true;',
      `globalThis.fetch = async () => new Response('{"latest":"999.0.0"}');`,
      '',
    ].join('\n'));
    const inTerminal = (cache: string, args: string[] = [], env: NodeJS.ProcessEnv = {}) =>
      run(['--no-color', '--cache-dir', join(base, cache), ...args], { NODE_OPTIONS: `--require "${preload}"`, ...env });

    const first = inTerminal('notice');
    assert.match(first.stderr, /gitlab-ci-check 999\.0\.0 is out \(you have \d+\.\d+\.\d+\)\. Run: npm install -g gitlab-ci-check@latest\n$/);
    assert.doesNotMatch(first.stdout, /999\.0\.0/);
    assert.equal(first.code, 1);
    assert.doesNotMatch(inTerminal('notice').stderr, /999\.0\.0/, 'told once');

    assert.doesNotMatch(inTerminal('off', ['--no-update-check']).stderr, /999\.0\.0/);
    assert.doesNotMatch(inTerminal('ci', [], { CI: 'true' }).stderr, /999\.0\.0/);
  });
});

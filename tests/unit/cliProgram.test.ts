// @mocha
/**
 * The `gitlab-ci-check` command line: defaults, each env-backed option, flag-over-env precedence, and usage errors.
 */

import * as assert from 'node:assert/strict';
import { CommanderError } from '@commander-js/extra-typings';
import { checksNamed, colorFromEnv, createProgram, type CliOptions, type Program } from '../../src/cli/program';

const ENV_OPTIONS: Array<[string, keyof CliOptions, string, unknown]> = [
  ['GCH_CONFIG_JSON', 'config', '{"cacheTime":5}', '{"cacheTime":5}'],
  ['GCH_LOG_LEVEL', 'logLevel', 'DEBUG', 'DEBUG'],
  ['GCH_CACHE_DIR', 'cacheDir', '/tmp/cache', '/tmp/cache'],
  ['GCH_TRUSTED_HOSTS', 'trustedHosts', 'one.example, two.example', ['one.example', 'two.example']],
  ['GCH_TOKENS_JSON', 'tokensJson', '{"gitlab.example.com":"t"}', '{"gitlab.example.com":"t"}'],
  ['GCH_TOKEN_HOSTS', 'tokenHosts', 'gitlab.example.com', 'gitlab.example.com'],
  ['GITLAB_TOKEN', 'gitlabToken', 'token-value', 'token-value'],
  ['GITLAB_HOST', 'gitlabHost', 'gitlab.example.com', 'gitlab.example.com'],
  ['CI_SERVER_HOST', 'serverHost', 'gitlab.example.com', 'gitlab.example.com'],
  ['CI_PROJECT_PATH', 'projectPath', 'group/project', 'group/project'],
  ['CI_COMMIT_SHA', 'commitSha', 'abc123', 'abc123'],
];
const ENV_NAMES = [...ENV_OPTIONS.map(([name]) => name), 'NO_COLOR', 'FORCE_COLOR'];

/**
 * Parses a command line with commander's output silenced.
 *
 * @param argv - Command-line arguments.
 * @returns The parsed program.
 * @throws {CommanderError} When commander rejects the command line or prints help or the version.
 */
function parseProgram(argv: string[]): Program {
  return createProgram('1.2.3', '/work')
    .exitOverride()
    .configureOutput({ writeOut: () => undefined, writeErr: () => undefined })
    .parse(argv, { from: 'user' });
}

/**
 * Parses a command line for its options alone.
 *
 * @param argv - Command-line arguments.
 * @returns The parsed options.
 */
function parse(argv: string[]): CliOptions {
  return parseProgram(argv).opts();
}

/**
 * Parses a command line that commander answers by printing and stopping, such as `--help` or a bad option.
 *
 * @param argv - Command-line arguments that make commander print and stop.
 * @returns The exit code commander chose, and what it wrote to stdout.
 */
function parseExit(argv: string[]): { exitCode: number; out: string } {
  let out = '';
  const program = createProgram('1.2.3', '/work')
    .exitOverride()
    .configureOutput({ writeOut: (text) => (out += text), writeErr: () => undefined });
  try {
    program.parse(argv, { from: 'user' });
  } catch (error) {
    assert.ok(error instanceof CommanderError);
    return { exitCode: error.exitCode, out };
  }
  assert.fail('expected commander to stop');
}

suite('CLI program', () => {
  let saved: NodeJS.ProcessEnv;

  setup(() => {
    saved = Object.fromEntries(ENV_NAMES.map((name) => [name, process.env[name]]));
    ENV_NAMES.forEach((name) => delete process.env[name]);
  });

  teardown(() => {
    ENV_NAMES.forEach((name) => {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    });
  });

  test('defaults: every check, fail on errors, root at the working directory', () => {
    const program = parseProgram([]);
    const options = program.opts();
    assert.deepEqual(options.checks, ['inputs', 'versions', 'local-includes', 'scripts']);
    assert.equal(checksNamed(program), false);
    assert.equal(options.failOn, 'error');
    assert.equal(options.codeQualityOutputFile, undefined);
    assert.equal(options.root, '/work');
    assert.equal(options.color, undefined);
    assert.deepEqual(program.processedArgs, [[]]);
    assert.deepEqual(options.token, []);
    assert.deepEqual(options.trustedHosts, []);
  });

  test('paths, root and checks', () => {
    const program = parseProgram(['--root', 'repo', '--checks', 'inputs, scripts', 'ci/**/*.yml', '!ci/old/**']);
    const options = program.opts();
    assert.equal(options.root, '/work/repo');
    assert.deepEqual(options.checks, ['inputs', 'scripts']);
    assert.equal(checksNamed(program), true);
    assert.deepEqual(program.processedArgs, [['ci/**/*.yml', '!ci/old/**']]);
  });


  for (const [name, key, value, expected] of ENV_OPTIONS) {
    test(`${name} sets ${key}`, () => {
      process.env[name] = value;
      assert.deepEqual(parse([])[key], expected);
    });
  }

  test('an option wins over its environment variable', () => {
    process.env.CI_SERVER_HOST = 'from-env.example';
    process.env.GCH_LOG_LEVEL = 'DEBUG';
    const options = parse(['--server-host', 'from-flag.example', '--log-level', 'WARN']);
    assert.equal(options.serverHost, 'from-flag.example');
    assert.equal(options.logLevel, 'WARN');
  });

  test('--log-level and GCH_LOG_LEVEL take any case', () => {
    assert.equal(parse(['--log-level', 'warn']).logLevel, 'WARN');
    process.env.GCH_LOG_LEVEL = 'debug';
    assert.equal(parse([]).logLevel, 'DEBUG');
  });

  test('colour: --color and --no-color, whatever the environment', () => {
    process.env.NO_COLOR = '1';
    assert.equal(parse(['--color']).color, true);
    process.env.FORCE_COLOR = '1';
    assert.equal(parse(['--no-color']).color, false);
    assert.equal(parse([]).color, undefined);
  });

  test('update check: on by default, off with --no-update-check', () => {
    assert.equal(parse([]).updateCheck, true);
    assert.equal(parse(['--no-update-check']).updateCheck, false);
  });

  const COLOR_ENV: Array<[NodeJS.ProcessEnv, boolean | undefined]> = [
    [{}, undefined],
    [{ FORCE_COLOR: '' }, true],
    [{ FORCE_COLOR: '1' }, true],
    [{ FORCE_COLOR: '3' }, true],
    [{ FORCE_COLOR: 'true' }, true],
    [{ FORCE_COLOR: '0' }, false],
    [{ FORCE_COLOR: 'false' }, false],
    [{ NO_COLOR: '1' }, false],
    [{ NO_COLOR: '' }, undefined],
    [{ NO_COLOR: '1', FORCE_COLOR: '1' }, true],
  ];
  for (const [env, expected] of COLOR_ENV) {
    test(`colour from the environment as Node reads it: ${JSON.stringify(env)}`, () => {
      assert.equal(colorFromEnv(env), expected);
    });
  }

  test('--strict is off by default', () => {
    assert.equal(parse([]).strict, undefined);
    assert.equal(parse(['--strict']).strict, true);
  });

  test('--token is repeatable and splits at the first =', () => {
    const options = parse(['--token', 'one.example=abc', '--token', 'two.example=d=e']);
    assert.deepEqual(options.token, [{ host: 'one.example', token: 'abc' }, { host: 'two.example', token: 'd=e' }]);
  });

  test('ShellCheck options', () => {
    const options = parse([
      '--shellcheck-path', '/opt/shellcheck', '--shellcheck-shell', 'sh', '--shellcheck-severity', 'style',
      '--shellcheck-exclude', 'SC2086,SC2154', '--known-variables', 'deploy_*,TOKEN',
    ]);
    assert.equal(options.shellcheckPath, '/opt/shellcheck');
    assert.equal(options.shellcheckShell, 'sh');
    assert.equal(options.shellcheckSeverity, 'style');
    assert.deepEqual(options.shellcheckExclude, ['SC2086', 'SC2154']);
    assert.deepEqual(options.knownVariables, ['deploy_*', 'TOKEN']);
  });

  test('ShellCheck install: off by default, with the pinned version', () => {
    const options = parse([]);
    assert.equal(options.installShellcheck, undefined);
    assert.equal(options.shellcheckVersion, 'v0.12.0');
    assert.equal(options.shellcheckChecksum, undefined);
  });

  test('--shellcheck-version and --shellcheck-checksum imply --install-shellcheck', () => {
    const version = parse(['--shellcheck-version', '0.11.0']);
    assert.equal(version.installShellcheck, true);
    assert.equal(version.shellcheckVersion, 'v0.11.0');

    const checksum = parse(['--shellcheck-checksum', `sha256:${'AB'.repeat(32)}`]);
    assert.equal(checksum.installShellcheck, true);
    assert.equal(checksum.shellcheckChecksum, 'ab'.repeat(32));

    const empty = parse(['--shellcheck-checksum', '']);
    assert.equal(empty.installShellcheck, true);
    assert.equal(empty.shellcheckChecksum, '');
  });

  test('fail-on and Code Quality output file', () => {
    const options = parse(['--fail-on', 'warning', '--code-quality-output-file', 'report.json']);
    assert.equal(options.failOn, 'warning');
    assert.equal(options.codeQualityOutputFile, 'report.json');
  });

  for (const argv of [
    ['--fail-on', 'critical'],
    ['--log-level', 'verbose'],
    ['--format', 'codequality'],
    ['--shellcheck-shell', 'zsh'],
    ['--shell', 'sh'],
    ['--checks', 'inputs,bogus'],
    ['--checks', ','],
    ['--token', 'no-equals'],
    ['--shellcheck-version', 'latest'],
    ['--shellcheck-checksum', 'abc'],
    ['--install-shellcheck', '--shellcheck-path', '/opt/shellcheck'],
    ['--shellcheck-version', '0.11.0', '--shellcheck-path', '/opt/shellcheck'],
    ['--unknown'],
  ]) {
    test(`usage error: ${argv.join(' ')}`, () => {
      assert.equal(parseExit(argv).exitCode, 1);
    });
  }

  test('--help and --version print and exit 0', () => {
    const help = parseExit(['--help']);
    assert.equal(help.exitCode, 0);
    const unwrapped = help.out.replace(/\s+/g, ' ');
    for (const name of ENV_NAMES) assert.ok(unwrapped.includes(`env: ${name}`), `help names ${name}`);
    const version = parseExit(['--version']);
    assert.equal(version.exitCode, 0);
    assert.equal(version.out.trim(), '1.2.3');
  });
});

/**
 * The `gitlab-ci-check` command line. Every environment variable the CLI reads has an option; the option wins.
 */

import * as path from 'node:path';
import { Command, InvalidArgumentError, Option } from '@commander-js/extra-typings';
import { CHECKS } from '../mcp/tools/validation';
import { DEFAULT_SHELLCHECK_VERSION } from '../core/shellcheck/install';
import { SHELLCHECK_LEVELS, SHELLCHECK_SHELLS } from '../utils/shellcheckOutput';
import type { FindingSeverity } from '../core/validation/findings';

export const CLI_CHECKS = [...CHECKS, 'scripts'] as const;
export type CliCheck = (typeof CLI_CHECKS)[number];
export const SEVERITIES = ['error', 'warning', 'information'] as const satisfies readonly FindingSeverity[];
const LOG_LEVELS = ['DEBUG', 'INFO', 'WARN', 'ERROR'] as const;

export interface HostToken {
  host: string;
  token: string;
}

/** A command line the CLI can't run, found after parsing (a path that matches nothing); exit 2. */
export class UsageError extends Error {}

/** The program {@link createProgram} builds, with its typed options. */
export type Program = ReturnType<typeof createProgram>;

/** The parsed options. */
export type CliOptions = ReturnType<Program['opts']>;

/**
 * Splits a comma-separated option value.
 *
 * @param value - A comma-separated option value.
 * @returns The trimmed, non-empty items.
 */
function list(value: string): string[] {
  return value.split(',').map((item) => item.trim()).filter(Boolean);
}

/**
 * Parses one `--token` value and adds it to the earlier ones.
 *
 * @param value - `<host>=<token>`; the token may itself contain `=`.
 * @param previous - Tokens from earlier `--token` options.
 * @returns `previous` with this token added.
 * @throws {InvalidArgumentError} When the value has no host or no token.
 */
function collectToken(value: string, previous: HostToken[]): HostToken[] {
  const at = value.indexOf('=');
  if (at <= 0 || at === value.length - 1) throw new InvalidArgumentError('Expected <host>=<token>.');
  return [...previous, { host: value.slice(0, at).trim(), token: value.slice(at + 1) }];
}

/**
 * Narrows a string to a check name.
 *
 * @param value - Candidate check name.
 * @returns `true` when `value` is one of {@link CLI_CHECKS}.
 */
function isCheck(value: string): value is CliCheck {
  return CLI_CHECKS.some((check) => check === value);
}

/**
 * Parses the `--checks` value.
 *
 * @param value - The `--checks` value.
 * @returns The named checks.
 * @throws {InvalidArgumentError} When a name isn't a check, or none is given.
 */
function parseChecks(value: string): CliCheck[] {
  const checks = list(value);
  const unknown = checks.filter((check) => !isCheck(check));
  if (unknown.length > 0) throw new InvalidArgumentError(`Unknown check: ${unknown.join(', ')}. Choose from ${CLI_CHECKS.join(', ')}.`);
  if (checks.length === 0) throw new InvalidArgumentError('Name at least one check.');
  return checks.filter(isCheck);
}

/**
 * Tells a log level from any other text.
 *
 * @param value - Upper-cased option value.
 * @returns `true` for one of {@link LOG_LEVELS}.
 */
function isLogLevel(value: string): value is (typeof LOG_LEVELS)[number] {
  return LOG_LEVELS.some((level) => level === value);
}

/**
 * Parses the `--log-level` value, in any case.
 *
 * @param value - A level such as `debug` or `DEBUG`.
 * @returns The level in upper case.
 * @throws {InvalidArgumentError} When the value isn't a log level.
 */
function parseLogLevel(value: string): (typeof LOG_LEVELS)[number] {
  const level = value.toUpperCase();
  if (!isLogLevel(level)) throw new InvalidArgumentError(`Allowed choices are ${LOG_LEVELS.join(', ')}.`);
  return level;
}

/**
 * Parses the `--shellcheck-version` value.
 *
 * @param value - A release such as `v0.12.0` or `0.12.0`.
 * @returns The release tag, with its `v`.
 * @throws {InvalidArgumentError} When the value isn't a version.
 */
function parseShellcheckVersion(value: string): string {
  if (!/^v?\d+\.\d+\.\d+$/.test(value)) throw new InvalidArgumentError('Expected a version such as v0.12.0.');
  return value.startsWith('v') ? value : `v${value}`;
}

/**
 * Parses the `--shellcheck-checksum` value.
 *
 * @param value - A SHA-256 digest, optionally prefixed `sha256:` as GitHub shows it. Empty means none, so a CI/CD
 * component can always pass its optional checksum input.
 * @returns The digest in lower-case hex, or `''` for none.
 * @throws {InvalidArgumentError} When the value isn't a SHA-256 digest.
 */
function parseChecksum(value: string): string {
  if (value === '') return '';
  const digest = value.replace(/^sha256:/i, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(digest)) throw new InvalidArgumentError('Expected a SHA-256 digest: 64 hex characters.');
  return digest;
}

/**
 * Reads colour from the environment the way Node does: `FORCE_COLOR` set to `''`, `1`, `2`, `3` or `true` turns it
 * on and any other value off, and wins over `NO_COLOR`; a non-empty `NO_COLOR` turns it off.
 *
 * @param env - The process environment.
 * @returns Whether to colour, or `undefined` when neither variable decides.
 */
export function colorFromEnv(env: NodeJS.ProcessEnv): boolean | undefined {
  if (env.FORCE_COLOR !== undefined) return ['', '1', '2', '3', 'true'].includes(env.FORCE_COLOR);
  if (env.NO_COLOR) return false;
  return undefined;
}

const HELP_AFTER = `
Exit codes:
  0  no finding at or above --fail-on
  1  at least one finding at or above --fail-on
  2  usage error: a bad option, a path that matches nothing, ShellCheck missing when scripts is in --checks, or
     a --shellcheck-version other than the default without --shellcheck-checksum
  3  internal error, a file that couldn't be read, or --install-shellcheck couldn't download or verify ShellCheck
  4  with --strict, no finding at or above --fail-on but a check couldn't run in full

Examples:
  $ gitlab-ci-check
  $ gitlab-ci-check 'ci/**/*.yml' '!ci/legacy/**'
  $ gitlab-ci-check --checks inputs,local-includes --fail-on warning
  $ gitlab-ci-check --code-quality-output-file gl-code-quality-report.json`;

/**
 * Builds the command line: its paths argument, every option with its environment variable, and the help text.
 *
 * @param version - Printed by `--version`.
 * @param cwd - Directory `--root` resolves from, and its default.
 * @returns The commander program, without an action.
 */
export function createProgram(version: string, cwd: string) {
  return new Command('gitlab-ci-check')
    .description('Check GitLab CI files: component inputs, local includes, component versions and job scripts.')
    .version(version)
    .argument('[paths...]', 'files, directories or quoted globs relative to --root; prefix one with ! to exclude (default: every GitLab CI file)')
    .addOption(new Option('--root <dir>', 'project root').argParser((value) => path.resolve(cwd, value)).default(cwd, 'the current directory'))
    .addOption(new Option('--checks <list>', 'comma-separated checks to run').argParser(parseChecks).default<CliCheck[]>([...CLI_CHECKS], CLI_CHECKS.join(',')))
    .addOption(new Option('--fail-on <severity>', 'lowest severity that fails the run').choices(SEVERITIES).default('error' as const))
    .addOption(new Option('--code-quality-output-file <file>', 'also write a GitLab Code Quality report to this file'))
    .addOption(new Option('--strict', 'exit 4 when a check couldn\'t run in full: a failed fetch, a host not contacted, ShellCheck failing or skipped'))
    // Not .env(): commander would treat FORCE_COLOR=0 as set. colorFromEnv reads both variables as Node does.
    .addOption(new Option('--color', 'force colour in stylish output (default: on for a terminal) (env: FORCE_COLOR)'))
    .addOption(new Option('--no-color', 'turn colour off (env: NO_COLOR)'))
    // Not .env() either: =0 or empty must not count as set. updateCheckEnabled reads both variables.
    .addOption(new Option('--no-update-check', 'don\'t look up a newer version on npm (env: GCH_NO_UPDATE_CHECK, NO_UPDATE_NOTIFIER; never done when CI is set or output is piped)'))
    .addOption(new Option('--config <json>', 'settings as JSON, keyed without the gitlabComponentHelper. prefix').env('GCH_CONFIG_JSON'))
    .addOption(new Option('--log-level <level>', `stderr log level: ${LOG_LEVELS.join(', ')}, in any case`).argParser(parseLogLevel).env('GCH_LOG_LEVEL'))
    .addOption(new Option('--cache-dir <dir>', 'component cache directory').env('GCH_CACHE_DIR'))
    .addOption(new Option('--trusted-hosts <hosts>', 'comma-separated GitLab hosts the CLI may contact').env('GCH_TRUSTED_HOSTS').argParser(list).default([]))
    .addOption(new Option('--tokens-json <json>', 'tokens as {"<host>": "<token>"}').env('GCH_TOKENS_JSON'))
    .addOption(new Option('--token <host=token>', 'a token for one host (repeatable); GCH_TOKEN_<HOST> variables are read too').argParser(collectToken).default([]))
    .addOption(new Option('--token-hosts <hosts>', 'comma-separated hosts GCH_TOKEN_<HOST> variables may bind to').env('GCH_TOKEN_HOSTS'))
    .addOption(new Option('--gitlab-token <token>', 'token for --gitlab-host').env('GITLAB_TOKEN'))
    .addOption(new Option('--gitlab-host <host>', 'host for --gitlab-token (default: gitlab.com)').env('GITLAB_HOST'))
    .addOption(new Option('--server-host <host>', 'GitLab host of this project; trusted, and expands $CI_SERVER_* in component paths').env('CI_SERVER_HOST'))
    .addOption(new Option('--project-path <path>', 'project path, to expand $CI_PROJECT_* in component paths').env('CI_PROJECT_PATH'))
    .addOption(new Option('--commit-sha <sha>', 'commit, to expand $CI_COMMIT_SHA in component paths').env('CI_COMMIT_SHA'))
    .addOption(new Option('--shellcheck-path <path>', 'ShellCheck binary (default: shellcheck on PATH)'))
    .addOption(new Option('--install-shellcheck', 'download ShellCheck into the cache directory and run it instead of one on PATH').conflicts('shellcheckPath'))
    .addOption(
      new Option('--shellcheck-version <version>', 'ShellCheck release --install-shellcheck downloads; any but the default needs --shellcheck-checksum; implies --install-shellcheck')
        .argParser(parseShellcheckVersion)
        .default(DEFAULT_SHELLCHECK_VERSION)
        .implies({ installShellcheck: true })
    )
    .addOption(
      new Option('--shellcheck-checksum <sha256>', 'SHA-256 the ShellCheck archive for this platform must have (default: built in for the default version); implies --install-shellcheck')
        .argParser(parseChecksum)
        .implies({ installShellcheck: true })
    )
    .addOption(new Option('--shellcheck-shell <dialect>', 'shell dialect ShellCheck checks scripts against').choices(SHELLCHECK_SHELLS))
    .addOption(new Option('--shellcheck-severity <level>', 'lowest ShellCheck level reported').choices(SHELLCHECK_LEVELS))
    .addOption(new Option('--shellcheck-exclude <codes>', 'comma-separated ShellCheck codes to ignore, e.g. SC2086').argParser(list))
    .addOption(new Option('--known-variables <names>', 'comma-separated CI/CD variables (names or globs) set outside the file').argParser(list))
    .addHelpText('after', HELP_AFTER)
    .showHelpAfterError('(run with --help for usage)');
}

/**
 * Tells whether `--checks` was given, rather than its default used.
 *
 * @param program - The program, after parsing.
 * @returns `true` when the checks came from `--checks`: they run even when their setting is off, and fail the run
 * when they can't.
 */
export function checksNamed(program: Program): boolean {
  return program.getOptionValueSource('checks') === 'cli';
}

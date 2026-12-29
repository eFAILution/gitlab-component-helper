/**
 * Entry point of `gitlab-ci-check`: check GitLab CI files and exit 0 (clean), 1 (findings at or above --fail-on),
 * 2 (usage error), 3 (internal error or an unreadable file) or 4 (with --strict, a check couldn't run in full).
 */

import { existsSync, realpathSync, statSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { CommanderError } from '@commander-js/extra-typings';
import { CONFIG_DEFAULTS } from '../core/config/defaults';
import { getRuntime } from '../core/runtime';
import { DEFAULT_SHELLCHECK_VERSION, installShellcheck } from '../core/shellcheck/install';
import type { ShellcheckRunSettings } from '../core/shellcheck/lintUnits';
import type { FindingSeverity } from '../core/validation/findings';
import { createFixedRepoContext } from '../adapters/node/fixedRepoContext';
import { bootstrap } from '../mcp/bootstrap';
import { createComponentServices } from '../mcp/services';
import { collectFiles, globBase } from '../mcp/tools/ciFiles';
import { HANDOFF_ENV } from '../mcp/tokenHandoff';
import { TOKEN_ENV_PREFIX, TOKEN_HOSTS_ENV, TOKENS_JSON_ENV } from '../mcp/adapters/secrets';
import { createFileStorage, resolveCacheDir } from '../mcp/adapters/storage';
import { isShellcheckLevel, isShellcheckShell } from '../utils/shellcheckOutput';
import { formatCodeQuality } from './formatters/codeQuality';
import { formatStylish } from './formatters/stylish';
import { checksNamed, colorFromEnv, createProgram, UsageError, type CliCheck, type CliOptions } from './program';
import { runChecks, type FileResult, type RunResult } from './run';
import { startUpdateCheck, updateCheckEnabled, type UpdateCheck } from './updateCheck';

declare const GCH_VERSION: string | undefined;

const EXIT_FINDINGS = 1;
const EXIT_USAGE = 2;
const EXIT_INTERNAL = 3;
const EXIT_INCOMPLETE = 4;
const SEVERITY_RANK: Record<FindingSeverity, number> = { error: 2, warning: 1, information: 0 };

/**
 * Narrows parsed JSON to an object.
 *
 * @param value - Parsed JSON.
 * @returns `true` for a plain object (not an array or null).
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parses an option holding a JSON object.
 *
 * @param text - An option's value.
 * @param option - The option's name, for the error message.
 * @returns The value parsed as a JSON object.
 * @throws {UsageError} When the value isn't JSON or isn't an object.
 */
function parseJsonObject(text: string, option: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new UsageError(`${option} is not valid JSON`);
  }
  if (!isRecord(value)) throw new UsageError(`${option} must be a JSON object`);
  return value;
}

/**
 * Takes every token variable out of the environment, so no child process (ShellCheck, git) inherits one.
 *
 * @param env - The process environment; token variables are deleted from it.
 * @returns The `GCH_TOKEN_<HOST>` variables that were removed, for bootstrap to bind.
 */
function takeTokenVariables(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const taken: NodeJS.ProcessEnv = {};
  for (const name of Object.keys(env)) {
    if (name.startsWith(TOKEN_ENV_PREFIX)) taken[name] = env[name];
    if (name.startsWith(TOKEN_ENV_PREFIX) || [TOKENS_JSON_ENV, TOKEN_HOSTS_ENV, HANDOFF_ENV, 'GITLAB_TOKEN'].includes(name)) {
      delete env[name];
    }
  }
  return taken;
}

/**
 * Builds the settings layer the command line sets.
 *
 * @param opts - Parsed options.
 * @returns `--config` merged with the ShellCheck options as one settings object, or `undefined` when neither is set.
 * @throws {UsageError} When `--config` isn't a JSON object.
 */
function configJson(opts: CliOptions): string | undefined {
  const settings: Record<string, unknown> = {
    ...(opts.config ? parseJsonObject(opts.config, '--config') : {}),
    ...(opts.shellcheckPath ? { 'shellcheck.path': opts.shellcheckPath } : {}),
    ...(opts.shellcheckShell ? { 'shellcheck.shell': opts.shellcheckShell } : {}),
    ...(opts.shellcheckSeverity ? { 'shellcheck.severity': opts.shellcheckSeverity } : {}),
    ...(opts.shellcheckExclude ? { 'shellcheck.exclude': opts.shellcheckExclude } : {}),
    ...(opts.knownVariables ? { 'shellcheck.knownVariables': opts.knownVariables } : {}),
  };
  return Object.keys(settings).length > 0 ? JSON.stringify(settings) : undefined;
}

/**
 * Merges the `--token` pairs into `--tokens-json`.
 *
 * @param opts - Parsed options.
 * @returns `--tokens-json` with each `--token` pair added, or `undefined` when there are no tokens.
 * @throws {UsageError} When `--tokens-json` isn't a JSON object and `--token` needs merging into it.
 */
function tokensJson(opts: CliOptions): string | undefined {
  if (opts.token.length === 0) return opts.tokensJson;
  const tokens = opts.tokensJson ? parseJsonObject(opts.tokensJson, '--tokens-json') : {};
  opts.token.forEach(({ host, token }) => {
    tokens[host] = token;
  });
  return JSON.stringify(tokens);
}

/**
 * Builds the environment bootstrap reads from the options, so each variable's option takes effect.
 *
 * @param opts - Parsed options.
 * @param tokenVariables - `GCH_TOKEN_<HOST>` variables taken from the process environment.
 * @param env - The process environment, for `PATH` and the cache location.
 * @returns Only the variables bootstrap needs.
 */
function bootstrapEnv(opts: CliOptions, tokenVariables: NodeJS.ProcessEnv, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const entries: Array<[string, string | undefined]> = [
    ['PATH', env.PATH ?? env.Path],
    ['HOME', env.HOME],
    ['XDG_CACHE_HOME', env.XDG_CACHE_HOME],
    ['GCH_TRUSTED_HOSTS', [...opts.trustedHosts, ...(opts.serverHost ? [opts.serverHost] : [])].join(',')],
    [TOKENS_JSON_ENV, tokensJson(opts)],
    [TOKEN_HOSTS_ENV, opts.tokenHosts],
    ['GITLAB_TOKEN', opts.gitlabToken],
    ['GITLAB_HOST', opts.gitlabHost],
  ];
  return { ...tokenVariables, ...Object.fromEntries(entries.filter((entry): entry is [string, string] => !!entry[1])) };
}

/**
 * Tells whether a path is a directory or sits inside it.
 *
 * @param parent - A directory.
 * @param child - Any path.
 * @returns `true` when `child` is `parent` or inside it.
 */
function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * Resolves a path to the real directory it names or sits in.
 *
 * @param candidate - A file or directory path.
 * @returns The real path of the directory, or of the file's directory; `undefined` when it doesn't exist.
 */
function realDirectory(candidate: string): string | undefined {
  try {
    const real = realpathSync(candidate);
    return statSync(real).isDirectory() ? real : path.dirname(real);
  } catch {
    return undefined;
  }
}

/**
 * Finds the project a directory belongs to.
 *
 * @param dir - A directory outside `--root`.
 * @returns The nearest directory at or above `dir` holding `.git`, else `dir`: the project the path belongs to.
 */
function projectRoot(dir: string): string {
  for (let current = dir; ; current = path.dirname(current)) {
    if (existsSync(path.join(current, '.git'))) return current;
    if (path.dirname(current) === current) return dir;
  }
}

/**
 * Lists the roots the CLI may read, so files named on the command line are readable wherever they are. Local
 * includes in files outside `--root` resolve from their own project.
 *
 * @param root - `--root`, absolute.
 * @param patterns - The paths and globs from the command line; relative ones resolve from `root`.
 * @returns `--root`, then the project root of each path or glob outside it.
 */
export function workspaceRoots(root: string, patterns: readonly string[]): string[] {
  const roots = [realpathSync(root)];
  for (const pattern of patterns) {
    if (pattern.startsWith('!')) continue;
    const base = realDirectory(globBase(path.resolve(root, pattern).split(path.sep).join('/')));
    if (!base || roots.some((existing) => isInside(existing, base))) continue;
    const project = projectRoot(base);
    roots.splice(1, roots.length, ...roots.slice(1).filter((existing) => !isInside(project, existing)), project);
  }
  return roots;
}

/**
 * Translates the options into the command-line arguments the MCP bootstrap parses.
 *
 * @param opts - Parsed options.
 * @param patterns - The paths and globs from the command line.
 * @returns The MCP bootstrap's command-line arguments for these options.
 * @throws {UsageError} When `--config` isn't a JSON object.
 */
function bootstrapArgs(opts: CliOptions, patterns: readonly string[]): string[] {
  const config = configJson(opts);
  return [
    ...workspaceRoots(opts.root, patterns).flatMap((root) => ['--root', root]),
    ...(opts.cacheDir ? ['--cache-dir', opts.cacheDir] : []),
    ...(opts.logLevel ? ['--log-level', opts.logLevel] : []),
    ...(config ? ['--config', config] : []),
  ];
}

/**
 * Reads the ShellCheck settings from the layered config. A check named in `--checks` runs even when
 * `shellcheck.enabled` is off.
 *
 * @param checks - The checks to run.
 * @param named - Whether they came from `--checks`.
 * @returns How to run ShellCheck, or `undefined` when script checks are off.
 */
function shellcheckSettings(checks: ReadonlySet<CliCheck>, named: boolean): ShellcheckRunSettings | undefined {
  const config = getRuntime().config;
  if (!checks.has('scripts')) return undefined;
  if (!named && !config.get('shellcheck.enabled', CONFIG_DEFAULTS['shellcheck.enabled'])) return undefined;
  const shell = config.get<unknown>('shellcheck.shell', CONFIG_DEFAULTS['shellcheck.shell']);
  const severity = config.get<unknown>('shellcheck.severity', CONFIG_DEFAULTS['shellcheck.severity']);
  return {
    command: config.get('shellcheck.path', CONFIG_DEFAULTS['shellcheck.path']).trim() || 'shellcheck',
    options: {
      shell: isShellcheckShell(shell) ? shell : CONFIG_DEFAULTS['shellcheck.shell'],
      severity: isShellcheckLevel(severity) ? severity : CONFIG_DEFAULTS['shellcheck.severity'],
      exclude: config.get('shellcheck.exclude', CONFIG_DEFAULTS['shellcheck.exclude']),
    },
    knownVariables: config.get('shellcheck.knownVariables', CONFIG_DEFAULTS['shellcheck.knownVariables']),
  };
}

/**
 * Re-bases findings on the repository, since GitLab links Code Quality paths from the repository root.
 *
 * @param files - Findings per file, with paths relative to `root` or absolute.
 * @param root - `--root`, as a real path.
 * @returns The same findings with paths relative to the repository holding `root`; files outside it keep their path.
 */
function fromRepository(files: readonly FileResult[], root: string): FileResult[] {
  const repository = projectRoot(root);
  return files.map((file) => {
    const absolute = path.resolve(root, file.path);
    return isInside(repository, absolute)
      ? { ...file, path: path.relative(repository, absolute).split(path.sep).join('/') }
      : file;
  });
}

/**
 * Decides whether the run fails.
 *
 * @param result - The run's findings.
 * @param failOn - Lowest severity that fails the run.
 * @returns `true` when any finding is at or above `failOn`.
 */
function failed(result: RunResult, failOn: FindingSeverity): boolean {
  return result.files.some((file) => file.findings.some((finding) => SEVERITY_RANK[finding.severity] >= SEVERITY_RANK[failOn]));
}

/**
 * Adds the custom port to a server host that came from a GitLab job: `CI_SERVER_HOST` never has one, `CI_SERVER_FQDN`
 * does.
 *
 * @param serverHost - `--server-host`, or `CI_SERVER_HOST` when the option wasn't given.
 * @param env - The process environment.
 * @returns `CI_SERVER_FQDN` when it names the same server as `serverHost`, otherwise `serverHost`.
 */
export function serverHostWithPort(serverHost: string | undefined, env: NodeJS.ProcessEnv): string | undefined {
  const fqdn = env.CI_SERVER_FQDN;
  return serverHost && fqdn?.replace(/:\d+$/, '') === serverHost ? fqdn : serverHost;
}

/**
 * Prints the update notice after the results and notes.
 *
 * @param update - The lookup started at the beginning of the run, if any.
 */
async function printUpdateNotice(update: UpdateCheck | undefined): Promise<void> {
  const notice = await update?.finish();
  if (notice) process.stderr.write(`${notice}\n`);
}

/**
 * The program's action: checks the files the command line selects, and writes the report to stdout, a Code Quality
 * report to `--code-quality-output-file`, and notes to stderr.
 *
 * @param patterns - The paths and globs from the command line.
 * @param options - Parsed options.
 * @param checksNamed - Whether the checks came from `--checks`.
 * @param env - The process environment; token variables are removed from it.
 * @param version - The running version, to look for a newer one; without it there is no update check.
 * @returns The exit code: 3 when a file couldn't be read, else 1 when a finding is at or above `--fail-on`, else 4
 * with `--strict` when a check couldn't run in full, else 0.
 * @throws {UsageError} For a command line that parses but can't run, such as a path that matches nothing.
 */
export async function check(patterns: string[], options: CliOptions, checksNamed: boolean, env: NodeJS.ProcessEnv, version?: string): Promise<number> {
  const opts = { ...options, serverHost: serverHostWithPort(options.serverHost, env) };
  const tokenVariables = takeTokenVariables(env);
  if (!existsSync(opts.root) || !statSync(opts.root).isDirectory()) throw new UsageError(`--root ${opts.root} is not a directory`);
  if (opts.installShellcheck && !opts.shellcheckChecksum && opts.shellcheckVersion !== DEFAULT_SHELLCHECK_VERSION) {
    throw new UsageError(`--shellcheck-version ${opts.shellcheckVersion} needs --shellcheck-checksum; only ${DEFAULT_SHELLCHECK_VERSION} has built-in checksums.`);
  }

  // Started here, once the option errors are ruled out, so the lookup runs while the files are checked.
  const update = version !== undefined && updateCheckEnabled({ enabled: opts.updateCheck, env, stdoutIsTTY: process.stdout.isTTY === true, stderrIsTTY: process.stderr.isTTY === true, version })
    ? startUpdateCheck(version, env, { fetch, now: Date.now, storage: createFileStorage(resolveCacheDir(opts.cacheDir, env)) })
    : undefined;

  // The CI variables describe the project being checked, not a project an absolute path outside --root points at.
  const root = realpathSync(opts.root);
  const context = await bootstrap(bootstrapArgs(opts, patterns), bootstrapEnv(opts, tokenVariables, env), opts.root, {
    repoContext: (fallback) => createFixedRepoContext(
      { gitlabInstance: opts.serverHost, projectPath: opts.projectPath, commitSha: opts.commitSha },
      fallback,
      (file) => isInside(root, file),
    ),
  });
  const selection = await collectFiles(context.workspace, patterns);
  if (selection.unmatched.length > 0) {
    throw new UsageError(selection.unmatched.map((pattern) => `No files matching '${pattern}' were found.`).join('\n'));
  }

  const checks = new Set(opts.checks);
  const shellcheck = shellcheckSettings(checks, checksNamed);
  if (shellcheck && opts.installShellcheck) {
    shellcheck.command = await installShellcheck({
      version: opts.shellcheckVersion,
      checksum: opts.shellcheckChecksum || undefined,
      cacheDir: resolveCacheDir(opts.cacheDir, env),
    });
  }
  const result = await runChecks({
    context: { ...context, services: createComponentServices(context.isHostAllowed, context.specCache) },
    root,
    files: selection.files,
    checks,
    explicitChecks: checksNamed,
    shellcheck,
  });
  if (selection.truncated) result.notes.push(`Stopped after ${selection.files.length} files; pass paths to check the rest.`);

  process.stdout.write(formatStylish(result.files, { color: opts.color ?? colorFromEnv(env) ?? process.stdout.isTTY === true }));
  if (opts.codeQualityOutputFile) {
    const file = path.resolve(opts.codeQualityOutputFile);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, formatCodeQuality(fromRepository(result.files, root)));
  }
  result.notes.forEach((note) => process.stderr.write(`${note}\n`));
  await printUpdateNotice(update);
  if (result.unreadable.length > 0) return EXIT_INTERNAL;
  if (failed(result, opts.failOn)) return EXIT_FINDINGS;
  return opts.strict && (result.incomplete || selection.truncated) ? EXIT_INCOMPLETE : 0;
}

/**
 * Exits once stdout has drained; pending cache timers would otherwise keep the process alive.
 *
 * @param code - Exit code.
 */
function exit(code: number): void {
  process.stdout.write('', () => process.exit(code));
}

/**
 * Maps what the program threw to an exit code.
 *
 * @param error - What parsing or the action threw.
 * @returns The exit code: commander's own for `--help` and `--version`, 2 for a usage error, else 3.
 */
function exitCodeFor(error: unknown): number {
  if (!(error instanceof CommanderError)) return EXIT_INTERNAL;
  // Commander reports its own parse errors with exit code 1; the CLI keeps 1 for findings.
  return error.exitCode === 1 ? EXIT_USAGE : error.exitCode;
}

if (require.main === module) {
  let code = 0;
  const version = typeof GCH_VERSION === 'string' ? GCH_VERSION : '0.0.0-dev';
  createProgram(version, process.cwd())
    // Throw instead of exiting, so stdout drains first and parse errors get the usage exit code.
    .exitOverride()
    .action(async (patterns, opts, command) => {
      try {
        code = await check(patterns, opts, checksNamed(command), process.env, version);
      } catch (error) {
        if (error instanceof UsageError) command.error(error.message, { exitCode: EXIT_USAGE });
        throw error;
      }
    })
    .parseAsync()
    .then(() => exit(code), (error: unknown) => {
      if (!(error instanceof CommanderError)) {
        process.stderr.write(`gitlab-ci-check failed: ${error instanceof Error ? error.message : String(error)}\n`);
      }
      exit(exitCodeFor(error));
    });
}

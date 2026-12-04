/**
 * Run the user's ShellCheck binary over lint units and position its findings in the YAML source. Shared by the
 * extension's provider and the CLI; the caller extracts the units.
 */

import { execFile } from 'node:child_process';
import { runLintPool } from '../../utils/lintPool';
import type { LintUnit } from '../../utils/shellScriptExtractor';
import {
  buildShellcheckArgs,
  filterGitLabFalsePositives,
  mapToSource,
  parseShellcheckJson,
  type ShellcheckOptions,
  type SourceFinding,
} from '../../utils/shellcheckOutput';

/** Longest a single ShellCheck run may take before it's killed. */
const RUN_TIMEOUT_MS = 10_000;
/** ShellCheck processes run at once for one document. */
const MAX_CONCURRENT_RUNS = 4;

/** The ShellCheck binary couldn't be found (ENOENT); the message is the command that was tried. */
export class ShellcheckNotFoundError extends Error {}

export interface ShellcheckRunSettings {
  /** Binary to run: a path, or `shellcheck` from `PATH`. */
  command: string;
  options: ShellcheckOptions;
  /** Names or globs of variables set outside the file, so SC2154 isn't reported for them. */
  knownVariables: readonly string[];
}

/**
 * Runs ShellCheck with `input` on stdin. ShellCheck exits non-zero when it has findings, so any run that produced
 * output counts as success, unless the process was killed by the timeout or `signal`.
 *
 * @param command - Binary name or path.
 * @param args - ShellCheck arguments.
 * @param input - Script to lint.
 * @param signal - Aborting it kills the process.
 * @returns ShellCheck's stdout.
 */
function runShellcheck(command: string, args: string[], input: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      command,
      args,
      { timeout: RUN_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8', signal },
      (error, stdout) => {
        if (signal.aborted) reject(signal.reason);
        else if (error?.code === 'ENOENT') reject(new ShellcheckNotFoundError(command));
        else if (error?.killed) reject(error);
        else if (stdout) resolve(stdout);
        else if (error) reject(error);
        else resolve('');
      },
    );
    // The process may exit before reading all of stdin; the callback reports the outcome.
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(input);
  });
}

/**
 * Runs ShellCheck over each unit, at most {@link MAX_CONCURRENT_RUNS} at a time. A unit that fails (a timeout,
 * EACCES) is reported to `onError` and skipped.
 *
 * @param units - Lint units for one document.
 * @param settings - Binary, ShellCheck options and known variables.
 * @param signal - Aborting it stops the run.
 * @param onError - Told about each unit that failed.
 * @returns Filtered findings positioned in the source.
 * @throws {ShellcheckNotFoundError} When the binary is missing.
 */
export async function lintUnits(
  units: readonly LintUnit[],
  settings: ShellcheckRunSettings,
  signal: AbortSignal,
  onError: (error: unknown) => void,
): Promise<SourceFinding[]> {
  const args = buildShellcheckArgs(settings.options);
  const results = await runLintPool(
    units,
    async (unit, unitSignal) => {
      const stdout = await runShellcheck(settings.command, args, unit.content, unitSignal);
      return mapToSource(unit, filterGitLabFalsePositives(unit, parseShellcheckJson(stdout), settings.knownVariables));
    },
    {
      concurrency: MAX_CONCURRENT_RUNS,
      signal,
      isFatal: error => error instanceof ShellcheckNotFoundError,
      onError,
    },
  );
  return results.flat();
}

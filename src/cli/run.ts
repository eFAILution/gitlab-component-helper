/**
 * Run the checks over a set of files and collect findings with 1-based positions, plus notes on what couldn't be
 * checked.
 */

import * as path from 'node:path';
import type { Finding, FindingSeverity } from '../core/validation/findings';
import {
  lintUnits,
  ShellcheckNotFoundError,
  ShellcheckNotRunnableError,
  type ShellcheckRunSettings,
} from '../core/shellcheck/lintUnits';
import { extractLintUnits } from '../utils/shellScriptExtractor';
import type { ShellcheckLevel, SourceFinding } from '../utils/shellcheckOutput';
import { parseComponentRef } from '../core/validation/componentLookup';
import type { ToolContext } from '../mcp/tools/context';
import { groupFetchFailures } from '../mcp/tools/fetchFailures';
import { cleanName, cleanPath, cleanText } from '../mcp/tools/sanitize';
import { createValidationRunner, type Check } from '../mcp/tools/validation';
import { UsageError, type CliCheck } from './program';

export interface CliFinding {
  code: string;
  severity: FindingSeverity;
  message: string;
  /** 1-based. */
  line: number;
  /** 1-based, in UTF-16 code units. */
  column: number;
}

export interface FileResult {
  /** Relative to the root (absolute outside it), with `/` separators. */
  path: string;
  findings: CliFinding[];
}

export interface RunResult {
  files: FileResult[];
  filesChecked: number;
  /** Things the run couldn't check, for stderr. */
  notes: string[];
  /** Files that couldn't be read, as shown in the output. */
  unreadable: string[];
  /** Whether some check couldn't run in full: a fetch failed, a host was blocked, or ShellCheck failed or was skipped. */
  incomplete: boolean;
}

export interface RunInput {
  context: ToolContext;
  root: string;
  files: readonly string[];
  checks: ReadonlySet<CliCheck>;
  explicitChecks: boolean;
  /** Undefined when script checks are off. */
  shellcheck?: ShellcheckRunSettings;
}

const SHELLCHECK_SEVERITY: Record<ShellcheckLevel, FindingSeverity> = {
  error: 'error',
  warning: 'warning',
  info: 'information',
  style: 'information',
};

/**
 * Converts a validation finding to the CLI's shape.
 *
 * @param finding - A core validation finding, 0-based.
 * @returns The finding with 1-based line and column, its message cleaned of control characters and kept on one line.
 */
function fromFinding(finding: Finding): CliFinding {
  return {
    code: finding.code,
    severity: finding.severity,
    message: cleanText(finding.message).replace(/\s*\n\s*/g, ' '),
    line: finding.range.line + 1,
    column: finding.range.startCol + 1,
  };
}

/**
 * Says a failed fetch was never attempted when its host isn't trusted.
 *
 * @param finding - A core validation finding.
 * @param blockedHosts - Hosts the runner refused to contact, as it named them while fetching.
 * @returns The finding with a message about the untrusted host when it is a fetch failure for a component on one of
 * them, otherwise the finding as it was. The code stays `component-fetch-failed`.
 */
function explainBlockedHost(finding: Finding, blockedHosts: ReadonlySet<string>): Finding {
  if (finding.code !== 'component-fetch-failed') return finding;
  const expandedUrl = finding.metadata && 'expandedUrl' in finding.metadata ? finding.metadata.expandedUrl : undefined;
  const host = typeof expandedUrl === 'string' ? parseComponentRef(expandedUrl)?.gitlabInstance : undefined;
  if (host === undefined || !blockedHosts.has(host)) return finding;
  return {
    ...finding,
    message: `Not contacted: ${host} isn't a trusted host. Allow it with --server-host, --trusted-hosts or a token for it.`,
  };
}

/**
 * Indexes where each line of a document starts.
 *
 * @param text - A document.
 * @returns The offset of each line's start, ending lines at `\r\n`, `\r` or `\n` as `splitDocumentLines` does.
 */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (const match of text.matchAll(/\r\n|\r|\n/g)) starts.push((match.index ?? 0) + match[0].length);
  return starts;
}

/**
 * Converts ShellCheck findings to the CLI's shape.
 *
 * @param findings - ShellCheck findings positioned by source offset.
 * @param text - The document they're in.
 * @returns The findings with 1-based line and column and `SC####` codes, duplicates dropped.
 */
function fromShellcheck(findings: readonly SourceFinding[], text: string): CliFinding[] {
  const starts = lineStarts(text);
  const seen = new Set<string>();
  return findings.flatMap((finding) => {
    const id = `${finding.start}:${finding.end}:${finding.code}`;
    if (seen.has(id)) return [];
    seen.add(id);
    let line = starts.length - 1;
    while (line > 0 && starts[line] > finding.start) line--;
    return [{
      code: `SC${finding.code}`,
      severity: SHELLCHECK_SEVERITY[finding.level],
      message: cleanText(finding.message),
      line: line + 1,
      column: finding.start - starts[line] + 1,
    }];
  });
}

/**
 * Orders findings by where they are in the file.
 *
 * @param a - A finding.
 * @param b - Another finding.
 * @returns A sort order by line, then column.
 */
function byPosition(a: CliFinding, b: CliFinding): number {
  return a.line - b.line || a.column - b.column;
}

/**
 * Describes an error that stops ShellCheck running at all.
 *
 * @param error - An error from {@link lintUnits}.
 * @returns Why ShellCheck can't run, or undefined for any other error.
 */
function shellcheckProblem(error: unknown): string | undefined {
  if (error instanceof ShellcheckNotFoundError) return `ShellCheck not found at '${cleanPath(error.message)}'`;
  if (error instanceof ShellcheckNotRunnableError) return `ShellCheck at '${cleanPath(error.command)}' can't be run (${error.code})`;
  return undefined;
}

/**
 * Runs the validation checks and ShellCheck over each file.
 *
 * @param input - Files, checks and how to reach GitLab and ShellCheck.
 * @returns Findings per file, notes on what couldn't be checked, the files that couldn't be read, and whether the run
 * was incomplete.
 * @throws {UsageError} When `scripts` was named in `--checks` and ShellCheck isn't found or can't be run.
 */
export async function runChecks(input: RunInput): Promise<RunResult> {
  const { context, root, files, checks } = input;
  const runnerChecks = new Set([...checks].filter((check): check is Check => check !== 'scripts'));
  const runner = createValidationRunner(context, { forceVersionCheck: input.explicitChecks && checks.has('versions') });
  let shellcheck = checks.has('scripts') ? input.shellcheck : undefined;
  let shellcheckProblemNote = '';
  const scriptFailures: string[] = [];
  const results: FileResult[] = [];
  const unreadable: string[] = [];

  for (const file of files) {
    const fromRoot = path.relative(root, file);
    // Files from a pattern outside the root keep their absolute path.
    const relative = (fromRoot.startsWith('..') || path.isAbsolute(fromRoot) ? file : fromRoot).split(path.sep).join('/');
    const findings: CliFinding[] = [];
    let text: string | null = null;
    if (runnerChecks.size > 0) {
      const validation = await runner.validateFile(file, runnerChecks);
      if (validation) {
        text = validation.text;
        // The runner learns a host is blocked while fetching for this file, so its set is complete by now.
        const blockedHosts = new Set(runner.blockedHosts());
        findings.push(...validation.findings.map((finding) => fromFinding(explainBlockedHost(finding, blockedHosts))));
      }
    } else {
      text = await context.workspace.readText(file);
    }
    if (text === null) {
      unreadable.push(relative);
      continue;
    }
    if (shellcheck) {
      try {
        const units = extractLintUnits(text);
        const lint = await lintUnits(units, shellcheck, new AbortController().signal, (error) => scriptFailures.push(`${cleanPath(relative)}: ${cleanText(error)}`));
        findings.push(...fromShellcheck(lint, text));
      } catch (error) {
        const problem = shellcheckProblem(error);
        if (problem === undefined) throw error;
        if (input.explicitChecks) throw new UsageError(`${problem}. Install it or pass --shellcheck-path.`);
        shellcheckProblemNote = `${problem}; script checks skipped. Install it or pass --shellcheck-path.`;
        shellcheck = undefined;
      }
    }
    results.push({ path: relative, findings: findings.sort(byPosition) });
  }

  const blocked = runner.blockedHosts().map(cleanName);
  const versionLookupFailed = runner.versionLookupFailed();
  const fetchFailures = groupFetchFailures(runner);
  const notes = [
    ...fetchFailures.map((group) => `${group.requests} request(s) to ${group.host} failed: ${group.hint}`),
    blocked.length > 0
      ? `Not contacted: ${blocked.join(', ')}. Allow a host with --trusted-hosts, --server-host or a token for it.`
      : '',
    versionLookupFailed.length > 0 ? `Versions for ${versionLookupFailed.length} component(s) could not be checked: the lookup failed.` : '',
    runner.versionCheckDisabled() ? 'The version check is off (versionCheck.enabled). Pass --checks with versions to run it anyway.' : '',
    shellcheckProblemNote,
    ...scriptFailures.map((failure) => `ShellCheck failed on a script block in ${failure}`),
    unreadable.length > 0 ? `Could not read: ${unreadable.map(cleanPath).join(', ')}` : '',
  ].filter(Boolean);

  const incomplete = fetchFailures.length > 0 || blocked.length > 0 || versionLookupFailed.length > 0
    || shellcheckProblemNote !== '' || scriptFailures.length > 0;
  return { files: results, filesChecked: results.length, notes, unreadable, incomplete };
}

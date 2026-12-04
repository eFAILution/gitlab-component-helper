/**
 * Findings as a GitLab Code Quality report, for `artifacts:reports:codequality`.
 */

import { createHash } from 'node:crypto';
import type { FindingSeverity } from '../../core/validation/findings';
import type { FileResult } from '../run';

const SEVERITY: Record<FindingSeverity, string> = { error: 'major', warning: 'minor', information: 'info' };

export interface CodeQualityIssue {
  description: string;
  check_name: string;
  fingerprint: string;
  severity: string;
  location: { path: string; lines: { begin: number } };
}

/**
 * Converts findings to GitLab Code Quality issues.
 *
 * @param files - Findings per file.
 * @returns One Code Quality issue per finding. The fingerprint hashes the code, path, position and message, so it's
 * stable across runs and lets GitLab compare a merge request's report with its target branch's.
 */
export function toCodeQuality(files: readonly FileResult[]): CodeQualityIssue[] {
  return files.flatMap((file) =>
    file.findings.map((finding) => ({
      description: finding.message,
      check_name: finding.code,
      fingerprint: createHash('sha256').update([finding.code, file.path, finding.line, finding.column, finding.message].join('\0')).digest('hex'),
      severity: SEVERITY[finding.severity],
      location: { path: file.path, lines: { begin: finding.line } },
    }))
  );
}

/**
 * Formats findings as a GitLab Code Quality report.
 *
 * @param files - Findings per file.
 * @returns The Code Quality report as pretty-printed JSON, `[]` when there are no findings.
 */
export function formatCodeQuality(files: readonly FileResult[]): string {
  return `${JSON.stringify(toCodeQuality(files), null, 2)}\n`;
}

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
 * @returns One Code Quality issue per finding. The fingerprint hashes the code, path and message, and which
 * occurrence of them in the file it is, but not the position: GitLab compares a merge request's report with its
 * target branch's by fingerprint, so a finding that only moves because lines were added above it stays the same issue.
 */
export function toCodeQuality(files: readonly FileResult[]): CodeQualityIssue[] {
  return files.flatMap((file) => {
    const occurrences = new Map<string, number>();
    return file.findings.map((finding) => {
      const key = [finding.code, file.path, finding.message].join('\0');
      const occurrence = (occurrences.get(key) ?? 0) + 1;
      occurrences.set(key, occurrence);
      return {
        description: finding.message,
        check_name: finding.code,
        fingerprint: createHash('sha256').update(`${key}\0${occurrence}`).digest('hex'),
        severity: SEVERITY[finding.severity],
        location: { path: file.path, lines: { begin: finding.line } },
      };
    });
  });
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

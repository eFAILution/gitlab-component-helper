/**
 * Findings in the layout of ESLint's `stylish` formatter: each file's path underlined, one aligned row per finding,
 * and a problem count. Prints nothing when there are no findings.
 */

import type { FindingSeverity } from '../../core/validation/findings';
import { cleanPath } from '../../mcp/tools/sanitize';
import type { FileResult } from '../run';

type Style = 'bold' | 'dim' | 'underline' | 'red' | 'yellow' | 'blue';

const ANSI: Record<Style, [number, number]> = {
  bold: [1, 22],
  dim: [2, 22],
  underline: [4, 24],
  red: [31, 39],
  yellow: [33, 39],
  blue: [34, 39],
};

const SEVERITY_LABEL: Record<FindingSeverity, string> = { error: 'error', warning: 'warning', information: 'info' };
const SEVERITY_STYLE: Record<FindingSeverity, Style> = { error: 'red', warning: 'yellow', information: 'blue' };

/**
 * Counts a noun, pluralised.
 *
 * @param count - How many.
 * @param word - Singular noun.
 * @returns `1 error`, `2 errors`.
 */
function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/**
 * Formats findings in ESLint's stylish layout: each file's path, one aligned row per finding, then a summary.
 *
 * @param files - Findings per file.
 * @param options - `color` adds ANSI styles.
 * @returns The report, or an empty string when there are no findings.
 */
export function formatStylish(files: readonly FileResult[], { color }: { color: boolean }): string {
  const paint = (text: string, ...styles: Style[]) =>
    color ? styles.reduce((out, style) => `\u001b[${ANSI[style][0]}m${out}\u001b[${ANSI[style][1]}m`, text) : text;
  const counts: Record<FindingSeverity, number> = { error: 0, warning: 0, information: 0 };
  let output = '';

  for (const file of files) {
    if (file.findings.length === 0) continue;
    const rows = file.findings.map((finding) => {
      counts[finding.severity]++;
      return { line: String(finding.line), column: String(finding.column), finding };
    });
    const width = (pick: (row: (typeof rows)[number]) => string) => Math.max(...rows.map((row) => pick(row).length));
    const lineWidth = width((row) => row.line);
    const columnWidth = width((row) => row.column);
    const severityWidth = width((row) => SEVERITY_LABEL[row.finding.severity]);
    const messageWidth = width((row) => row.finding.message);

    output += `\n${paint(cleanPath(file.path), 'underline')}\n`;
    for (const { line, column, finding } of rows) {
      const position = paint(`${line.padStart(lineWidth)}:${column.padEnd(columnWidth)}`, 'dim');
      const label = SEVERITY_LABEL[finding.severity];
      const severity = paint(label, SEVERITY_STYLE[finding.severity]) + ' '.repeat(severityWidth - label.length);
      const message = finding.message.padEnd(messageWidth);
      output += `  ${position}  ${severity}  ${message}  ${paint(finding.code, 'dim')}\n`;
    }
  }

  const total = counts.error + counts.warning + counts.information;
  if (total === 0) return '';
  const summary = `✖ ${plural(total, 'problem')} (${plural(counts.error, 'error')}, ${plural(counts.warning, 'warning')}, ${counts.information} info)`;
  return `${output}\n${paint(summary, counts.error > 0 ? 'red' : 'yellow', 'bold')}\n`;
}

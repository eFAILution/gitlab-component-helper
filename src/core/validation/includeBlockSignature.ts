/**
 * A signature of the part of a CI file that include validation depends on, so a pass can be skipped when an edit
 * did not touch it (typing in a job's `script:` leaves every include finding where it was).
 */

const INCLUDE_KEY = /^include:/;
const TOP_LEVEL_CONTENT = /^[^\s#-]/;
const TOP_LEVEL_LIST_ITEM = /^-/;
/** YAML anchors, aliases and merge keys let an include entry borrow from text outside the block. */
const YAML_REFERENCE = /(^|[\s:[{,-])[&*]\w|<<:/;

function endOfIncludeBlock(lines: readonly string[], startLine: number): number {
  for (let line = startLine + 1; line < lines.length; line++) {
    if (TOP_LEVEL_CONTENT.test(lines[line]) && !TOP_LEVEL_LIST_ITEM.test(lines[line])) return line;
  }
  return lines.length;
}

/**
 * The signature for a document's lines. Covers the `include:` block with its line numbers (findings are anchored by
 * line, so moving the block changes it). Falls back to the whole text, so nothing is ever skipped, when there is no
 * top-level `include:` block or the rest of the file uses YAML references.
 */
export function includeBlockSignature(lines: readonly string[]): string {
  const startLine = lines.findIndex(line => INCLUDE_KEY.test(line));
  const wholeText = lines.join('\n');
  if (startLine === -1) return wholeText;

  const endLine = endOfIncludeBlock(lines, startLine);
  const outside = [...lines.slice(0, startLine), ...lines.slice(endLine)];
  if (outside.some(line => YAML_REFERENCE.test(line))) return wholeText;

  return `${startLine}\n${lines.slice(startLine, endLine).join('\n')}`;
}

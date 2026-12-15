/**
 * Snippet inserted when a component is picked from completion: the reference itself, plus an `inputs:` block with
 * each required input as a tab stop when the include item has no `inputs:` yet. Pure, so the indentation logic is
 * unit-tested without VS Code.
 */

const COMPONENT_KEY_LINE = /^(\s*)(-\s+)?component:/;
const INPUTS_KEY_LINE = /^(\s*)(-\s+)?inputs:/;
const INPUTS_INDENT_STEP = 2;

/** Escape the characters a VS Code snippet treats as syntax. */
export function escapeSnippetText(text: string): string {
  return text.replace(/[\\$}]/g, (char) => `\\${char}`);
}

const indentOf = (line: string): number => line.length - line.trimStart().length;
const isBlank = (line: string): boolean => line.trim().length === 0;

/** Does this line start an `inputs:` key at exactly `keyIndent`, either on its own line or after the item's `- `? */
function isInputsKeyAt(line: string, keyIndent: number): boolean {
  const match = INPUTS_KEY_LINE.exec(line);
  if (!match) return false;
  return match[1].length + (match[2]?.length ?? 0) === keyIndent;
}

/**
 * Does the include item that owns the `component:` key on `lineIndex` already declare `inputs:`?
 *
 * Looks at sibling keys on both sides of the `component:` line, stopping at the item's first line (above) and at the
 * next item or a shallower line (below). `startsItem` is true when the key shares its line with the item's `- `.
 */
export function includeItemHasInputs(
  lines: readonly string[],
  lineIndex: number,
  keyIndent: number,
  startsItem: boolean,
): boolean {
  // A `- component:` line is the item's first line, so nothing above it belongs to the item.
  for (let above = startsItem ? -1 : lineIndex - 1; above >= 0; above--) {
    const line = lines[above];
    if (isBlank(line)) continue;
    if (isInputsKeyAt(line, keyIndent)) return true;
    if (indentOf(line) < keyIndent) return false;
  }
  for (let below = lineIndex + 1; below < lines.length; below++) {
    const line = lines[below];
    if (isBlank(line)) continue;
    if (indentOf(line) < keyIndent) return false;
    if (isInputsKeyAt(line, keyIndent)) return true;
  }
  return false;
}

export interface ComponentInsertInput {
  /** Document lines. */
  lines: readonly string[];
  /** Line of the `component:` key being completed. */
  lineIndex: number;
  /** The reference to insert, exactly as it should be written. */
  componentUrl: string;
  /** Names of the component's required inputs, in spec order. */
  requiredInputs: readonly string[];
  /** Text on the line after the cursor; anything but whitespace means the context is unclear. */
  textAfterCursor: string;
}

/**
 * Build the snippet body for picking a component.
 *
 * Continuation lines are indented relative to the line's own leading whitespace, because VS Code re-applies that
 * whitespace to every line of a snippet. For `  - component:` the `inputs:` key therefore sits 2 columns in (under
 * `component`), and for a bare `component:` key it sits at the same column.
 *
 * @returns The snippet text, or `undefined` when a plain insert is better: no required inputs, `inputs:` already
 *   present, text after the cursor, or a line that isn't a block-style `component:` key.
 */
export function buildComponentInsertSnippet(input: ComponentInsertInput): string | undefined {
  const { lines, lineIndex, componentUrl, requiredInputs, textAfterCursor } = input;
  if (requiredInputs.length === 0 || !isBlank(textAfterCursor)) return undefined;

  const match = COMPONENT_KEY_LINE.exec(lines[lineIndex] ?? '');
  if (!match) return undefined;

  const leading = match[1].length;
  const relativeKeyIndent = match[2]?.length ?? 0;
  if (includeItemHasInputs(lines, lineIndex, leading + relativeKeyIndent, match[2] !== undefined)) return undefined;

  const keyPad = ' '.repeat(relativeKeyIndent);
  const valuePad = ' '.repeat(relativeKeyIndent + INPUTS_INDENT_STEP);
  const inputLines = requiredInputs.map((name, index) => `${valuePad}${escapeSnippetText(name)}: \${${index + 1}}`);
  return [escapeSnippetText(componentUrl), `${keyPad}inputs:`, ...inputLines].join('\n') + '$0';
}

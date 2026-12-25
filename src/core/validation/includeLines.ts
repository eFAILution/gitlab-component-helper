/**
 * Map parsed include entries back to the document lines they were written on, so findings anchor where the user
 * wrote the include or input.
 */

import { Logger } from '../../utils/logger';
import { findIncludeLine, includeKeyAndUrl, type IncludeEntry } from '../../utils/includeMatcher';
import { splitDocumentLines } from './findings';

const logger = Logger.getInstance();

/** The document text, or its lines already split (a validation pass splits once and shares them). */
export type DocumentSource = string | string[];

function linesOf(source: DocumentSource): string[] {
  return typeof source === 'string' ? splitDocumentLines(source) : source;
}

/**
 * Locate the document line of the include entry at {@link includeIndex}.
 *
 * Two include entries can share an identical key+URL (e.g. the same component included twice with different
 * inputs). Matching on key+URL alone returns the first occurrence for both, mis-anchoring the second entry's
 * diagnostics onto the first. To disambiguate, this counts how many earlier entries in the parsed `includes`
 * array carry the same key+URL and returns the correspondingly-numbered occurrence in the document — relying
 * on the array being built in document order.
 *
 * @param source       The document text or its lines; scanned line by line for the include.
 * @param includes     The full parsed include list, in document order.
 * @param includeIndex The position in `includes` of the entry to locate.
 * @returns The 0-based line number of the matching include declaration, or `0` when no matching line is found
 *          (e.g. the URL doesn't appear literally on a single line — folded scalar, alias). Callers use the
 *          returned line as the anchor for a diagnostic range.
 */
export function findLineForComponent(source: DocumentSource, includes: IncludeEntry[], includeIndex: number): number {
  const { key, url } = includeKeyAndUrl(includes[includeIndex]);

  // The occurrence ordinal: how many entries at-or-before includeIndex share this exact key+URL.
  let targetOccurrence = 0;
  for (let k = 0; k <= includeIndex; k++) {
    const prior = includeKeyAndUrl(includes[k]);
    if (prior.key === key && prior.url === url) {
      targetOccurrence++;
    }
  }

  logger.debug(`[ValidationProvider] Looking for include URL: ${url} (occurrence ${targetOccurrence})`, 'ValidationProvider');

  const lines = linesOf(source);
  const line = findIncludeLine(lines, key, url, targetOccurrence);
  if (line !== -1) {
    logger.debug(`[ValidationProvider] Found include at line ${line}: ${lines[line].trim()}`, 'ValidationProvider');
    return line;
  }
  logger.debug(`[ValidationProvider] Include URL not found, returning 0`, 'ValidationProvider');
  return 0;
}

/**
 * The column where `inputName` starts on a line that sets it, or -1. Only a whole key counts, bare or quoted, so `os`
 * is not found inside `macos:` or inside another input's value.
 */
export function inputKeyColumn(lineText: string, inputName: string): number {
  const keyStart = lineText.length - lineText.trimStart().length;
  for (const quote of ['', '"', "'"]) {
    const key = `${quote}${inputName}${quote}`;
    if (lineText.startsWith(key, keyStart) && /^\s*:(\s|$)/.test(lineText.slice(keyStart + key.length))) {
      return keyStart + quote.length;
    }
  }
  return -1;
}

/**
 * The columns of the value `inputName` is given on its own line, quotes included, or `null` when the value isn't a
 * plain one written there (a list, a block, an anchor).
 */
export function inputValueSpan(lineText: string, inputName: string): { startCol: number; endCol: number } | null {
  const keyColumn = inputKeyColumn(lineText, inputName);
  if (keyColumn === -1) return null;
  const colon = lineText.indexOf(':', keyColumn + inputName.length);
  const startCol = colon + 1 + lineText.slice(colon + 1).search(/\S|$/);
  const rest = lineText.slice(startCol);
  const quoted = /^(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')(?=\s*(?:#|$))/.exec(rest);
  const plain = /^["'[{|>&*!#]/.test(rest) ? '' : rest.replace(/\s+#.*$/, '').trimEnd();
  const value = quoted ? quoted[0] : plain;
  return value === '' ? null : { startCol, endCol: startCol + value.length };
}

const isBlankOrComment = (lineText: string): boolean => /^\s*(#|$)/.test(lineText);
const indentOf = (lineText: string): number => lineText.length - lineText.trimStart().length;
/** The column a line's content starts at, past any `- `. */
const contentColumn = (lineText: string): number => /^\s*(?:-\s+)*/.exec(lineText)?.[0].length ?? 0;

/**
 * The line of the include entry's own `inputs:` key, or -1. `keyColumn` is the column of the entry's `component:` or
 * `local:` key.
 */
function findInputsLine(lines: readonly string[], componentLine: number, keyColumn: number): number {
  const isInEntry = (line: number) => isBlankOrComment(lines[line]) || indentOf(lines[line]) >= keyColumn;

  // `inputs:` may come before `component:`, so start from the entry's first line: the one with its `-`.
  let first = componentLine;
  if (indentOf(lines[first]) === keyColumn) {
    while (first > 0 && isInEntry(first - 1)) first--;
    if (first > 0 && contentColumn(lines[first - 1]) === keyColumn) first--;
  }

  let inputsLine = first;
  const isInputsKey = (line: number) => contentColumn(lines[line]) === keyColumn && /^(["']?)inputs\1\s*:/.test(lines[line].slice(keyColumn));
  while (!isInputsKey(inputsLine)) {
    inputsLine++;
    if (inputsLine >= lines.length || !isInEntry(inputsLine)) return -1;
  }
  return inputsLine;
}

/**
 * The lines holding the include entry's own inputs. A key nested in an input's value, or one in the next include, is
 * not among them.
 */
function ownInputLines(lines: readonly string[], componentLine: number): number[] {
  const keyColumn = contentColumn(lines[componentLine]);
  const inputsLine = findInputsLine(lines, componentLine, keyColumn);
  if (inputsLine === -1) return [];

  const own: number[] = [];
  for (let line = inputsLine + 1; line < lines.length; line++) {
    if (isBlankOrComment(lines[line])) continue;
    const indent = indentOf(lines[line]);
    if (indent <= keyColumn) break;
    if (own.length === 0 || indent === indentOf(lines[own[0]])) own.push(line);
  }
  return own;
}

/**
 * Locate the line that sets `inputName` in the include at {@link includeIndex}, falling back to the include's own line
 * when the input isn't written on a line of its own (e.g. flow-style `inputs: { … }`).
 */
export function findLineForInput(
  source: DocumentSource,
  includes: IncludeEntry[],
  includeIndex: number,
  inputName: string
): number {
  const lines = linesOf(source);
  const componentLine = findLineForComponent(lines, includes, includeIndex);
  return ownInputLines(lines, componentLine).find((line) => inputKeyColumn(lines[line], inputName) !== -1) ?? componentLine;
}

/** Where new inputs go in an include entry. */
export interface InputsInsertPosition {
  line: number;
  /** Indentation of the new inputs, or of the `inputs:` key when the entry needs one. */
  indentation: string;
  needsInputsSection: boolean;
}

/**
 * Where new inputs go for the include declared on `componentLine`: after its last input, or in a new `inputs:` block.
 * `null` when the entry isn't written one key per line (`{ local: … }`, `inputs: { … }`), where an added line would
 * break the YAML.
 */
export function findInputsInsertPosition(lines: readonly string[], componentLine: number): InputsInsertPosition | null {
  const lineText = lines[componentLine] ?? '';
  const keyColumn = contentColumn(lineText);
  if (!/^(["']?)(?:component|local)\1\s*:/.test(lineText.slice(keyColumn))) return null;

  const inputsLine = findInputsLine(lines, componentLine, keyColumn);
  if (inputsLine === -1) {
    return { line: endOfBlock(lines, componentLine, keyColumn), indentation: ' '.repeat(keyColumn), needsInputsSection: true };
  }
  if (!/:\s*(#.*)?$/.test(lines[inputsLine].slice(keyColumn).replace(/^(["']?)inputs\1\s*/, ''))) return null;

  const [firstInput] = ownInputLines(lines, componentLine);
  // A value on the line after `inputs:`, such as `{ a: 1 }` or `*shared`.
  if (firstInput !== undefined && /^\s*[{[*&!|>]/.test(lines[firstInput])) return null;
  return {
    line: endOfBlock(lines, inputsLine, keyColumn + 1),
    indentation: ' '.repeat(firstInput === undefined ? keyColumn + 2 : indentOf(lines[firstInput])),
    needsInputsSection: false,
  };
}

/** The line after the last one indented by at least `minIndent`, counting from `startLine`. */
function endOfBlock(lines: readonly string[], startLine: number, minIndent: number): number {
  let end = startLine + 1;
  for (let line = end; line < lines.length; line++) {
    if (indentOf(lines[line]) >= minIndent && lines[line].trim()) end = line + 1;
    else if (!isBlankOrComment(lines[line])) break;
  }
  return end;
}

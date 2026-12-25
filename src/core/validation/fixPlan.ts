/**
 * Pure planning of the text edits that fix validation findings. The providers turn each {@link PlannedEdit} into a
 * `vscode.WorkspaceEdit`; nothing here touches the editor, so it is unit-tested directly.
 */

import { renderDefaultValue, renderOptionValue } from '../../providers/completionInputContext';
import type { FindingRange } from './findings';
import type { DiagnosticMetadata, MissingRequiredInputMetadata } from './metadata';

/** A replacement (start != end) or an insertion (start == end) at a 0-based position. */
export interface PlannedEdit {
  line: number;
  startCol: number;
  endCol: number;
  newText: string;
}

/** A diagnostic reduced to what fixing needs. */
export interface FixableItem {
  range: FindingRange;
  metadata?: DiagnosticMetadata;
}

export interface FixPlanOptions {
  /** Include version bumps. Left off for `source.fixAll`, which can run on save. */
  includeVersionUpdates: boolean;
}

/** What inserting a missing input needs to know about it. */
export type MissingInputSpec = Pick<MissingRequiredInputMetadata, 'missingInput' | 'inputType' | 'inputDefault' | 'inputDescription'>;

interface InputsInsertPosition {
  line: number;
  indentation: string;
  needsInputsSection: boolean;
}

function indentOf(text: string): number {
  return text.length - text.trimStart().length;
}

/** Where new inputs go for the include declared on `componentLine`: after its last input, or in a new `inputs:` block. */
export function findInputsInsertPosition(lines: readonly string[], componentLine: number): InputsInsertPosition {
  const componentIndent = indentOf(lines[componentLine] ?? '');
  const inputsIndentation = ' '.repeat(componentIndent + 2);

  for (let i = componentLine + 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    const indent = indentOf(lines[i]);
    if (indent <= componentIndent) {
      return { line: i, indentation: inputsIndentation, needsInputsSection: true };
    }
    if (trimmed.startsWith('inputs:')) {
      return endOfInputsBlock(lines, i, indent, inputsIndentation);
    }
  }
  return { line: lines.length, indentation: inputsIndentation, needsInputsSection: true };
}

function endOfInputsBlock(
  lines: readonly string[],
  inputsLine: number,
  inputsIndent: number,
  inputsIndentation: string
): InputsInsertPosition {
  const entryIndentation = `${inputsIndentation}  `;
  for (let j = inputsLine + 1; j < lines.length; j++) {
    if (lines[j].trim() && indentOf(lines[j]) <= inputsIndent) {
      return { line: j, indentation: entryIndentation, needsInputsSection: false };
    }
  }
  return { line: lines.length, indentation: entryIndentation, needsInputsSection: false };
}

/** The value written for a missing input: its declared default, else a placeholder of the right type. */
export function placeholderValue(missing: MissingInputSpec): string {
  if (missing.inputDefault !== undefined) return renderDefaultValue(missing.inputDefault);
  switch (missing.inputType?.toLowerCase()) {
    case 'boolean':
      return 'true';
    case 'number':
    case 'integer':
      return '0';
    case 'array':
      return '[]';
    case 'object':
      return '{}';
    default:
      return `"" # ${missing.inputDescription || 'Set value'}`;
  }
}

/** One insertion that adds all `missing` inputs to the include on `componentLine`, with a single `inputs:` header if needed. */
export function planMissingInputsEdit(
  lines: readonly string[],
  componentLine: number,
  missing: readonly MissingInputSpec[]
): PlannedEdit {
  const position = findInputsInsertPosition(lines, componentLine);
  const entryIndentation = position.needsInputsSection ? `${position.indentation}  ` : position.indentation;
  const header = position.needsInputsSection ? `${position.indentation}inputs:\n` : '';
  const entries = missing.map(input => `${entryIndentation}${input.missingInput}: ${placeholderValue(input)}\n`).join('');
  // Past the last line with no trailing newline, the insert would otherwise glue onto that line's text.
  const lastLine = lines[lines.length - 1] ?? '';
  const needsLeadingNewline = position.line >= lines.length && lastLine !== '';
  return { line: position.line, startCol: 0, endCol: 0, newText: `${needsLeadingNewline ? '\n' : ''}${header}${entries}` };
}

/** Whether {@link planFixes} would produce an edit for this item. */
function isFixable({ metadata }: FixableItem, options: FixPlanOptions): boolean {
  if (metadata?.code === 'unknown-input') return Boolean(metadata.suggestion);
  if (metadata?.code === 'invalid-input-value') return metadata.suggestion !== undefined;
  if (metadata?.code === 'missing-required-input' || metadata?.code === 'component-url-scheme') return true;
  return options.includeVersionUpdates && metadata?.code === 'outdated-component-version';
}

/** How many of the items {@link planFixes} fixes. Several missing inputs on one include are several fixes, one edit. */
export function countFixes(items: readonly FixableItem[], options: FixPlanOptions): number {
  return items.filter(item => isFixable(item, options)).length;
}

function renameEdit(item: FixableItem): PlannedEdit[] {
  const { metadata, range } = item;
  if (metadata?.code !== 'unknown-input' || !metadata.suggestion) return [];
  return [{ ...range, newText: metadata.suggestion }];
}

function valueEdit(item: FixableItem): PlannedEdit[] {
  const { metadata, range } = item;
  if (metadata?.code !== 'invalid-input-value' || metadata.suggestion === undefined) return [];
  return [{ ...range, newText: renderOptionValue(metadata.suggestion) }];
}

function versionEdit(item: FixableItem): PlannedEdit[] {
  const { metadata, range } = item;
  if (metadata?.code !== 'outdated-component-version') return [];
  return [{ ...range, newText: metadata.latestVersion }];
}

function schemeEdit(item: FixableItem): PlannedEdit[] {
  const { metadata, range } = item;
  if (metadata?.code !== 'component-url-scheme') return [];
  return [{ ...range, newText: '' }];
}

function missingInputEdits(lines: readonly string[], items: readonly FixableItem[]): PlannedEdit[] {
  const byLine = new Map<number, MissingRequiredInputMetadata[]>();
  for (const { metadata, range } of items) {
    if (metadata?.code !== 'missing-required-input') continue;
    byLine.set(range.line, [...(byLine.get(range.line) ?? []), metadata]);
  }
  return [...byLine].map(([line, missing]) => planMissingInputsEdit(lines, line, missing));
}

/**
 * Every edit that fixes the items unambiguously: names and values with a single clear suggestion, a `https://` dropped from a
 * component path, missing required inputs added as placeholders, and (when asked) version bumps. Sorted bottom to top so no edit shifts another's position.
 */
export function planFixes(lines: readonly string[], items: readonly FixableItem[], options: FixPlanOptions): PlannedEdit[] {
  const edits = [
    ...items.flatMap(renameEdit),
    ...items.flatMap(valueEdit),
    ...items.flatMap(schemeEdit),
    ...missingInputEdits(lines, items),
    ...(options.includeVersionUpdates ? items.flatMap(versionEdit) : []),
  ];
  return edits.sort((a, b) => b.line - a.line || b.startCol - a.startCol);
}

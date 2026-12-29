/**
 * Pure planning of the text edits that fix validation findings. The providers turn each {@link PlannedEdit} into a
 * `vscode.WorkspaceEdit`; nothing here touches the editor, so it is unit-tested directly.
 */

import { renderDefaultValue, renderOptionValue } from '../../providers/completionInputContext';
import { closestInput } from './closestInputs';
import type { FindingRange } from './findings';
import { findInputsInsertPosition } from './includeLines';
import type { DiagnosticMetadata, MissingRequiredInputMetadata, UnknownInputMetadata } from './metadata';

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

/**
 * One insertion that adds all `missing` inputs to the include on `componentLine`, with a single `inputs:` header if
 * needed. `null` when a line can't be added there safely.
 */
export function planMissingInputsEdit(
  lines: readonly string[],
  componentLine: number,
  missing: readonly MissingInputSpec[]
): PlannedEdit | null {
  const position = findInputsInsertPosition(lines, componentLine);
  if (!position) return null;
  const entryIndentation = position.needsInputsSection ? `${position.indentation}  ` : position.indentation;
  const header = position.needsInputsSection ? `${position.indentation}inputs:\n` : '';
  const entries = missing.map(input => `${entryIndentation}${input.missingInput}: ${placeholderValue(input)}\n`).join('');
  // Past the last line with no trailing newline, the insert would otherwise glue onto that line's text.
  const lastLine = lines[lines.length - 1] ?? '';
  const needsLeadingNewline = position.line >= lines.length && lastLine !== '';
  return { line: position.line, startCol: 0, endCol: 0, newText: `${needsLeadingNewline ? '\n' : ''}${header}${entries}` };
}

/**
 * Whether the suggested name is only suggested once in its include. When two typos stand for the same input, renaming
 * both would repeat the key, and only the author knows which value is right.
 */
function isClearRename({ suggestion, unknownInput, unknownInputs, unusedInputs }: UnknownInputMetadata): boolean {
  if (!suggestion) return false;
  return !unknownInputs.some(other => other !== unknownInput && closestInput(other, unusedInputs) === suggestion);
}

/** The misspelled input of the same include that stands for this missing one, if there is one. */
function typoOf(missing: MissingRequiredInputMetadata, items: readonly FixableItem[]): UnknownInputMetadata | undefined {
  for (const { metadata } of items) {
    if (metadata?.code !== 'unknown-input' || metadata.includeIndex !== missing.includeIndex) continue;
    if (metadata.suggestion === missing.missingInput) return metadata;
  }
  return undefined;
}

/** Whether {@link planFixes} fixes this item, with an edit of its own or through the rename of a typo. */
function isFixable(
  lines: readonly string[],
  { metadata, range }: FixableItem,
  items: readonly FixableItem[],
  options: FixPlanOptions
): boolean {
  if (metadata?.code === 'unknown-input') return isClearRename(metadata);
  if (metadata?.code === 'invalid-input-value') return metadata.suggestion !== undefined;
  if (metadata?.code === 'missing-required-input') {
    const typo = typoOf(metadata, items);
    return typo ? isClearRename(typo) : findInputsInsertPosition(lines, range.line) !== null;
  }
  if (metadata?.code === 'component-url-scheme') return true;
  return options.includeVersionUpdates && metadata?.code === 'outdated-component-version';
}

/** How many of the items {@link planFixes} fixes. Several missing inputs on one include are several fixes, one edit. */
export function countFixes(lines: readonly string[], items: readonly FixableItem[], options: FixPlanOptions): number {
  return items.filter(item => isFixable(lines, item, items, options)).length;
}

function renameEdit(item: FixableItem): PlannedEdit[] {
  const { metadata, range } = item;
  if (metadata?.code !== 'unknown-input' || !metadata.suggestion || !isClearRename(metadata)) return [];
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
    if (metadata?.code !== 'missing-required-input' || typoOf(metadata, items)) continue;
    byLine.set(range.line, [...(byLine.get(range.line) ?? []), metadata]);
  }
  return [...byLine].flatMap(([line, missing]) => planMissingInputsEdit(lines, line, missing) ?? []);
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

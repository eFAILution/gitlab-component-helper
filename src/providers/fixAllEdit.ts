/**
 * Turn the diagnostics currently shown for a document into one `WorkspaceEdit` that fixes them. Shared by the
 * `source.fixAll` provider and the "Fix all component issues" quick fix.
 */

import * as vscode from 'vscode';
import { countFixes, planFixes, type FixableItem, type FixPlanOptions } from '../core/validation/fixPlan';
import { splitDocumentLines } from '../core/validation/findings';
import { DIAGNOSTIC_SOURCE } from './findingToDiagnostic';
import { publishedDiagnosticsVersions, selectFreshItems } from './diagnosticsVersions';
import { readDiagnosticMetadata } from './validationMetadata';

/** Fixes that never change a version, so they are safe to run on save. */
export const SAFE_FIXES: FixPlanOptions = { includeVersionUpdates: false };
/** Every fix, including bumping outdated versions, for an explicit request. */
export const ALL_FIXES: FixPlanOptions = { includeVersionUpdates: true };

export function fixableItemsOf(document: vscode.TextDocument): FixableItem[] {
  return vscode.languages
    .getDiagnostics(document.uri)
    .filter(diagnostic => diagnostic.source === DIAGNOSTIC_SOURCE)
    .map(diagnostic => ({
      range: { line: diagnostic.range.start.line, startCol: diagnostic.range.start.character, endCol: diagnostic.range.end.character },
      metadata: readDiagnosticMetadata(diagnostic),
    }));
}

/** The edit that fixes everything `options` allows, with how many findings it fixes; `undefined` when nothing applies. */
export function buildFixAllEdit(
  document: vscode.TextDocument,
  options: FixPlanOptions
): { edit: vscode.WorkspaceEdit; fixCount: number } | undefined {
  // Diagnostic ranges are only valid for the text they were computed from.
  const items = selectFreshItems(fixableItemsOf(document), publishedDiagnosticsVersions, document.uri.toString(), document.version);
  const lines = splitDocumentLines(document.getText());
  const fixCount = countFixes(lines, items, options);
  if (fixCount === 0) return undefined;

  const edit = new vscode.WorkspaceEdit();
  for (const { line, startCol, endCol, newText } of planFixes(lines, items, options)) {
    edit.replace(document.uri, new vscode.Range(line, startCol, line, endCol), newText);
  }
  return { edit, fixCount };
}

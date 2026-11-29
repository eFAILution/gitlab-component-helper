/**
 * `source.fixAll.gitlabComponents`: applies only the unambiguous fixes (renames to a single clear suggestion, missing
 * required inputs as placeholders). It never bumps versions, because it can run on save.
 */

import * as vscode from 'vscode';
import { buildFixAllEdit, SAFE_FIXES } from './fixAllEdit';

const FIX_ALL_KIND = vscode.CodeActionKind.SourceFixAll.append('gitlabComponents');
const DOCUMENT_SELECTOR: vscode.DocumentSelector = [{ language: 'yaml' }, { language: 'shellscript' }];

function provideFixAllActions(document: vscode.TextDocument, context: vscode.CodeActionContext): vscode.CodeAction[] {
  if (!context.only?.contains(FIX_ALL_KIND)) return [];

  const fixes = buildFixAllEdit(document, SAFE_FIXES);
  if (!fixes) return [];

  const action = new vscode.CodeAction('Fix all component issues', FIX_ALL_KIND);
  action.edit = fixes.edit;
  return [action];
}

export function registerFixAllProvider(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.languages.registerCodeActionsProvider(
      DOCUMENT_SELECTOR,
      { provideCodeActions: (document, _range, actionContext) => provideFixAllActions(document, actionContext) },
      { providedCodeActionKinds: [FIX_ALL_KIND] }
    )
  );
}

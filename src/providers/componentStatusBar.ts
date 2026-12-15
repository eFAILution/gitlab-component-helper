/**
 * Status bar item for GitLab CI files: how many components the file includes and how many have updates.
 */

import * as vscode from 'vscode';
import { isGitLabCIFile } from '../utils/gitlabCiFileMatcher';
import { splitDocumentLines } from '../core/validation/findings';
import { readDiagnosticMetadata } from './validationMetadata';
import { countOutdated, scanComponentIncludes, type DiagnosticFact } from './componentIncludeScan';

const UPDATE_ALL_COMMAND = 'gitlab-component-helper.updateAllComponentVersions';
const STATUS_BAR_PRIORITY = 100;

export function statusBarText(componentCount: number, updateCount: number): string {
  const components = `$(package) ${componentCount} ${componentCount === 1 ? 'component' : 'components'}`;
  return updateCount > 0 ? `${components}  $(arrow-up) ${updateCount} ${updateCount === 1 ? 'update' : 'updates'}` : components;
}

function diagnosticFacts(document: vscode.TextDocument): DiagnosticFact[] {
  return vscode.languages.getDiagnostics(document.uri).map(diagnostic => ({
    range: { line: diagnostic.range.start.line, startCol: diagnostic.range.start.character, endCol: diagnostic.range.end.character },
    metadata: readDiagnosticMetadata(diagnostic),
  }));
}

function refresh(item: vscode.StatusBarItem, editor: vscode.TextEditor | undefined): void {
  if (!editor || !isGitLabCIFile(editor.document)) {
    item.hide();
    return;
  }
  const componentCount = scanComponentIncludes(splitDocumentLines(editor.document.getText())).length;
  const updateCount = countOutdated(diagnosticFacts(editor.document));
  item.text = statusBarText(componentCount, updateCount);
  item.color = updateCount > 0 ? new vscode.ThemeColor('editorWarning.foreground') : undefined;
  item.tooltip = updateCount > 0 ? 'Update all components to their latest version' : 'GitLab components in this file';
  item.show();
}

export function registerComponentStatusBar(context: vscode.ExtensionContext): void {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, STATUS_BAR_PRIORITY);
  item.command = UPDATE_ALL_COMMAND;
  const update = (): void => refresh(item, vscode.window.activeTextEditor);

  context.subscriptions.push(
    item,
    vscode.window.onDidChangeActiveTextEditor(update),
    vscode.languages.onDidChangeDiagnostics(event => {
      const active = vscode.window.activeTextEditor?.document.uri.toString();
      if (active && event.uris.some(uri => uri.toString() === active)) update();
    }),
    vscode.workspace.onDidChangeTextDocument(event => {
      if (event.document === vscode.window.activeTextEditor?.document) update();
    })
  );
  update();
}

import * as vscode from 'vscode';
import { isGitLabCIFile } from './utils/gitlabCiFileMatcher';

/**
 * Run `onFirstCiFile` once, the first time a GitLab CI file is open or comes into view. Until then the extension does
 * no cache loading and no network work, which keeps it quiet in workspaces that have no GitLab CI.
 */
export function whenFirstCiFileAppears(context: vscode.ExtensionContext, onFirstCiFile: () => void): void {
  let started = false;
  const check = (document: vscode.TextDocument | undefined): void => {
    if (started || !document || !isGitLabCIFile(document)) return;
    started = true;
    onFirstCiFile();
  };

  vscode.workspace.textDocuments.forEach(check);
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(check),
    vscode.window.onDidChangeActiveTextEditor(editor => check(editor?.document)),
  );
}

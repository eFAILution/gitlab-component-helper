/**
 * Code lens above each component include: `name · Update to X · Details · N inputs missing`. Built from the
 * published diagnostics and the document text only, so it never fetches from the network.
 */

import * as vscode from 'vscode';
import { isGitLabCIFile } from '../utils/gitlabCiFileMatcher';
import { splitDocumentLines } from '../core/validation/findings';
import { findOpenDocument } from '../commands/openDocumentGuard';
import { isLineInRange } from './hoverActions';
import { readDiagnosticMetadata } from './validationMetadata';
import { scanComponentIncludes, summarizeIncludeLine, type ComponentIncludeLine, type DiagnosticFact, type IncludeLineSummary } from './componentIncludeScan';

export const CODE_LENS_SETTING = 'codeLens.enabled';
const CONFIG_SECTION = 'gitlabComponentHelper';
const APPLY_EDIT_COMMAND = 'gitlab-component-helper.codeLens.replaceRange';
const FIX_INPUTS_COMMAND = 'gitlab-component-helper.codeLens.fixInputs';
const DETAILS_COMMAND = 'gitlab-component-helper.codeLens.showDetails';

export interface LensPart {
  title: string;
  command?: string;
  arguments?: unknown[];
}

/** The lens parts for one include, in display order. Only the parts that apply are returned. */
export function lensPartsFor(
  include: ComponentIncludeLine,
  summary: IncludeLineSummary,
  uri: vscode.Uri
): LensPart[] {
  const { range } = summary.update ?? {};
  return [
    { title: include.name },
    ...(summary.update && range
      ? [{ title: `Update to ${summary.update.latestVersion}`, command: APPLY_EDIT_COMMAND, arguments: [uri, range, summary.update.latestVersion] }]
      : []),
    { title: 'Details', command: DETAILS_COMMAND, arguments: [uri, include.line] },
    ...(summary.missingInputCount > 0
      ? [{ title: `${summary.missingInputCount} ${summary.missingInputCount === 1 ? 'input' : 'inputs'} missing`, command: FIX_INPUTS_COMMAND, arguments: [uri, include.line] }]
      : []),
  ];
}

function factsFor(uri: vscode.Uri): DiagnosticFact[] {
  return vscode.languages.getDiagnostics(uri).map(diagnostic => ({
    range: { line: diagnostic.range.start.line, startCol: diagnostic.range.start.character, endCol: diagnostic.range.end.character },
    metadata: readDiagnosticMetadata(diagnostic),
  }));
}

function isEnabled(): boolean {
  return vscode.workspace.getConfiguration(CONFIG_SECTION).get<boolean>(CODE_LENS_SETTING, true);
}

class ComponentCodeLensProvider implements vscode.CodeLensProvider {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.changed.event;

  refresh(): void {
    this.changed.fire();
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    if (!isEnabled() || !isGitLabCIFile(document)) return [];

    const facts = factsFor(document.uri);
    return scanComponentIncludes(splitDocumentLines(document.getText())).flatMap(include => {
      const range = new vscode.Range(include.line, 0, include.line, 0);
      return lensPartsFor(include, summarizeIncludeLine(include.line, facts), document.uri).map(part =>
        new vscode.CodeLens(range, { title: part.title, command: part.command ?? '', arguments: part.arguments })
      );
    });
  }
}

async function revealLine(uri: unknown, line: number): Promise<boolean> {
  const document = findOpenDocument(uri);
  if (!document || !isLineInRange(line, document.lineCount)) return false;
  const editor = await vscode.window.showTextDocument(document);
  const position = new vscode.Position(line, 0);
  editor.selection = new vscode.Selection(position, position);
  return true;
}

async function replaceRange(uri: unknown, range: { line: number; startCol: number; endCol: number }, newText: string): Promise<void> {
  const document = findOpenDocument(uri);
  if (!document || typeof newText !== 'string' || !isLineInRange(range?.line, document.lineCount)) return;
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, new vscode.Range(range.line, range.startCol, range.line, range.endCol), newText);
  await vscode.workspace.applyEdit(edit);
}

export function registerComponentCodeLens(context: vscode.ExtensionContext): void {
  const provider = new ComponentCodeLensProvider();
  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider([{ language: 'yaml' }, { language: 'shellscript' }], provider),
    vscode.languages.onDidChangeDiagnostics(() => provider.refresh()),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration(`${CONFIG_SECTION}.${CODE_LENS_SETTING}`)) provider.refresh();
    }),
    vscode.commands.registerCommand(APPLY_EDIT_COMMAND, replaceRange),
    vscode.commands.registerCommand(FIX_INPUTS_COMMAND, async (uri: unknown, line: number) => {
      if (!(await revealLine(uri, line))) return;
      await vscode.commands.executeCommand('editor.action.quickFix');
    }),
    vscode.commands.registerCommand(DETAILS_COMMAND, async (uri: unknown, line: number) => {
      if (!(await revealLine(uri, line))) return;
      await vscode.commands.executeCommand('editor.action.showHover');
    })
  );
}

/**
 * The QuickPick behind "Show all N unused inputs" and "Add all N missing inputs", for components with too many
 * inputs for individual quick fixes.
 */

import * as vscode from 'vscode';
import { closestInput, rankInputs } from '../core/validation/closestInputs';
import { splitDocumentLines } from '../core/validation/findings';
import { planMissingInputsEdit } from '../core/validation/fixPlan';
import type { ComponentParameter } from '../types/git-component';
import { renderDefaultValue } from './completionInputContext';

export interface InputSuggestionArgs {
  type: 'replace' | 'add';
  documentUri: string;
  range: vscode.Range;
  unknownInput?: string;
  /** The names to offer: the inputs a rename may use, or the missing ones to add. */
  availableInputs: string[];
  /** Full component-spec parameters, used to render descriptions/types alongside replacement suggestions. */
  componentInputs?: ComponentParameter[];
  componentName: string;
  /** Required parameters the document is missing, populated from diagnostic metadata. */
  missingInputs?: ComponentParameter[];
}

function replacementItems(args: InputSuggestionArgs): vscode.QuickPickItem[] {
  const unknownInput = args.unknownInput ?? '';
  const closest = closestInput(unknownInput, args.availableInputs);
  return rankInputs(unknownInput, args.availableInputs).map(name => {
    const details = args.componentInputs?.find(input => input.name === name);
    const recommended = name === closest ? ' (recommended)' : '';
    const detail = details?.description
      ? `${details.description}${details.type ? ` (${details.type})` : ''}${recommended}`
      : `Replace '${unknownInput}' with '${name}'${recommended}`;
    return { label: name, description: name === closest ? '$(star) Close match' : '', detail };
  });
}

function missingInputItems(args: InputSuggestionArgs): vscode.QuickPickItem[] {
  return (args.missingInputs ?? []).map(input => ({
    label: input.name,
    description: input.required ? 'Required' : 'Optional',
    detail: `${input.description} (${input.type}${input.default !== undefined ? `, default: ${renderDefaultValue(input.default)}` : ''})`,
  }));
}

async function applyReplacement(document: vscode.TextDocument, args: InputSuggestionArgs, selected: string): Promise<void> {
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, args.range, selected);
  await vscode.workspace.applyEdit(edit);
  vscode.window.showInformationMessage(`Replaced '${args.unknownInput}' with '${selected}'`);
}

async function applyAdditions(document: vscode.TextDocument, args: InputSuggestionArgs, selected: string[]): Promise<void> {
  const specs = selected.flatMap(name => {
    const input = args.missingInputs?.find(candidate => candidate.name === name);
    return [{ missingInput: name, inputType: input?.type ?? '', inputDefault: input?.default, inputDescription: input?.description ?? '' }];
  });
  const planned = planMissingInputsEdit(splitDocumentLines(document.getText()), args.range.start.line, specs);
  if (!planned) return;
  const edit = new vscode.WorkspaceEdit();
  edit.insert(document.uri, new vscode.Position(planned.line, planned.startCol), planned.newText);
  await vscode.workspace.applyEdit(edit);
  vscode.window.showInformationMessage(`Added ${selected.length} ${selected.length === 1 ? 'input' : 'inputs'}: ${selected.join(', ')}`);
}

export async function showInputSuggestionsQuickPick(args: InputSuggestionArgs): Promise<void> {
  const quickPick = vscode.window.createQuickPick();
  if (args.type === 'replace') {
    quickPick.title = `Replace '${args.unknownInput}' in component '${args.componentName}'`;
    quickPick.placeholder = 'Type to search, then press Enter to replace...';
    quickPick.items = replacementItems(args);
  } else {
    quickPick.title = `Add missing inputs to component '${args.componentName}'`;
    quickPick.placeholder = 'Select input(s) to add (use Ctrl/Cmd+Click for multiple)...';
    quickPick.canSelectMany = true;
    quickPick.items = missingInputItems(args);
  }

  quickPick.onDidAccept(async () => {
    const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(args.documentUri));
    await vscode.window.showTextDocument(document);
    const labels = quickPick.selectedItems.map(item => item.label);
    if (args.type === 'replace' && labels.length === 1) {
      await applyReplacement(document, args, labels[0]);
    } else if (args.type === 'add' && labels.length > 0) {
      await applyAdditions(document, args, labels);
    }
    quickPick.dispose();
  });
  quickPick.onDidHide(() => quickPick.dispose());
  quickPick.show();
}

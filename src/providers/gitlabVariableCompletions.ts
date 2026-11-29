import * as vscode from 'vscode';
import { getVariableCompletions } from '../utils/gitlabVariables';

/** Chars of the line prefix searched for a `$` that signals a variable is being typed. */
const VARIABLE_LOOKBACK = 10;

function toVariableItem(
  label: string,
  variable: { description: string; example: string },
  insertText?: string,
): vscode.CompletionItem {
  const item = new vscode.CompletionItem(label, vscode.CompletionItemKind.Variable);
  item.detail = variable.description;
  item.documentation = new vscode.MarkdownString(
    `**GitLab Predefined Variable**\n\n${variable.description}\n\n**Example:** \`${variable.example}\``,
  );
  if (insertText !== undefined) {
    item.insertText = insertText;
  }
  return item;
}

/**
 * GitLab predefined variable completions for the text before the cursor.
 *
 * After a `$` every variable is offered, inserted without its `$` since that is already typed; otherwise the
 * variables matching the prefix are offered by bare name.
 */
export function provideGitLabVariableCompletions(linePrefix: string): vscode.CompletionItem[] {
  const shouldProvideVariables = linePrefix.slice(-VARIABLE_LOOKBACK).includes('$');
  if (shouldProvideVariables) {
    return getVariableCompletions().map(variable => toVariableItem(`$${variable.name}`, variable, variable.name));
  }
  return getVariableCompletions(linePrefix).map(variable => toVariableItem(variable.name, variable));
}

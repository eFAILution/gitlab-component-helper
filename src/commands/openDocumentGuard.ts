import * as vscode from 'vscode';
import { isOpenDocumentUri } from '../providers/hoverActions';

function parseUri(value: unknown): vscode.Uri | undefined {
  if (value instanceof vscode.Uri) return value;
  if (typeof value !== 'string' || value.length === 0) return undefined;
  try {
    return vscode.Uri.parse(value, true);
  } catch {
    return undefined;
  }
}

/**
 * The open editor document a command argument names. Command arguments can come from a link in rendered markdown, so
 * a command must never open or edit a file just because a URI told it to.
 *
 * @param value A URI string or `Uri` taken from command arguments.
 * @returns     The document when the value parses and is open in VS Code, otherwise `undefined`.
 */
export function findOpenDocument(value: unknown): vscode.TextDocument | undefined {
  const uri = parseUri(value);
  if (!uri) return undefined;
  const key = uri.toString();
  const open = vscode.workspace.textDocuments;
  if (!isOpenDocumentUri(key, open.map((document) => document.uri.toString()))) return undefined;
  return open.find((document) => document.uri.toString() === key);
}

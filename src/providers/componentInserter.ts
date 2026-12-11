import * as vscode from 'vscode';
import { displayValue } from '../webview/ui/details/model';
import { Logger } from '../utils/logger';
import { generateComponentText, type GeneratableComponent } from './componentBrowserGenerate';
import { findComponentLineRange, parseExistingComponentText } from './componentBrowserEdit';
import { buildInsertSnippet, type InputSelection } from './componentInputSelection';
import { resolveServerFqdn } from './componentDetector';
import { planComponentInsertion } from './componentInsertionPoint';

const EDITOR_ACTIVATION_DELAY_MS = 50;

/** Narrow what `parseExistingComponentText` returns (typed `unknown`) to a mapping that may hold `inputs`. */
function isExistingComponentShape(value: unknown): value is { inputs?: Record<string, unknown> } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function describeInputs(count: number): string {
  return count > 0 ? ` with ${count} input parameter${count === 1 ? '' : 's'}` : '';
}

/**
 * Writes components into `.gitlab-ci.yml` files: a new `- component:` entry into the file being edited, or an in-place
 * update of the include a hover pointed at. Both paths build their text with `buildInsertSnippet`/`generateComponentText`,
 * which the details panel's preview calls too.
 */
export class ComponentInserter {
  private readonly logger = Logger.getInstance();

  /**
   * Insert a component into an editor, at the spot `planComponentInsertion` picks (or the cursor).
   *
   * @param component  The component at the version to write.
   * @param selections The inputs to write with their text; empty writes none.
   * @param target     The editor to write into; the caller passes the one the panel was opened from.
   */
  public async insert(
    component: GeneratableComponent,
    selections: readonly InputSelection[],
    target: vscode.TextEditor | undefined,
  ): Promise<void> {
    if (!target) {
      vscode.window.showErrorMessage('No active editor to insert component into');
      return;
    }

    await vscode.window.showTextDocument(target.document, target.viewColumn);
    await new Promise(resolve => setTimeout(resolve, EDITOR_ACTIVATION_DELAY_MS));

    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.uri.toString() !== target.document.uri.toString()) {
      vscode.window.showErrorMessage('Could not activate the original editor');
      return;
    }

    const serverFqdn = await resolveServerFqdn(editor.document.uri);
    const snippet = buildInsertSnippet(component, selections, serverFqdn);
    const planned = planComponentInsertion(editor.document.getText(), snippet);
    const range = planned
      ? new vscode.Range(planned.start.line, planned.start.character, planned.end.line, planned.end.character)
      : new vscode.Range(editor.selection.active, editor.selection.active);
    const insertion = planned?.text ?? snippet;

    await editor.edit(builder => builder.replace(range, insertion));
    const insertedEnd = new vscode.Position(range.start.line + insertion.split('\n').length - 1, 0);
    editor.revealRange(new vscode.Range(range.start, insertedEnd), vscode.TextEditorRevealType.InCenterIfOutsideViewport);

    vscode.window.showInformationMessage(`Inserted component: ${component.name}${describeInputs(selections.length)}`);
  }

  /**
   * Update the include a hover was opened on, in place.
   *
   * @param component   The component at the version to write.
   * @param documentUri The document holding the include.
   * @param position    A position on the include, from the hover.
   * @param selections  The inputs to keep, with their text.
   */
  public async editInPlace(
    component: GeneratableComponent,
    documentUri: string,
    position: { line: number; character: number },
    selections: readonly InputSelection[],
  ): Promise<void> {
    const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(documentUri));
    const editor = await vscode.window.showTextDocument(document, { preserveFocus: false });
    await new Promise(resolve => setTimeout(resolve, EDITOR_ACTIVATION_DELAY_MS));
    if (vscode.window.activeTextEditor !== editor) {
      await vscode.window.showTextDocument(document, editor.viewColumn);
    }

    const range = this.findRange(document, position.line, component.name);
    if (!range) {
      vscode.window.showErrorMessage(`Could not locate component ${component.name} in the document`);
      return;
    }

    const existing = parseExistingComponentText(document.getText(range));
    // No `serverFqdn`: an edit keeps the host form the line already uses. A variable reference round-trips through
    // `originalUrl`, and a literal host stays literal.
    const text = generateComponentText(
      component,
      false,
      selections.map(selection => selection.name),
      isExistingComponentShape(existing) ? existing : null,
      undefined,
      new Map(selections.map(selection => [selection.name, selection.value])),
    );
    await editor.edit(builder => builder.replace(range, text));

    vscode.window.showInformationMessage(`Updated component: ${component.name}${describeInputs(selections.length)}`);
  }

  /**
   * The inputs already written on an include, so the details panel can open with them ticked.
   *
   * @param documentUri The document holding the include.
   * @param position    A position on the include.
   * @param name        The component's name.
   * @returns           Each existing input with its value as typed; empty when the include cannot be found or has none.
   */
  public async readExistingInputs(
    documentUri: string,
    position: { line: number; character: number },
    name: string,
  ): Promise<InputSelection[]> {
    try {
      const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(documentUri));
      const range = this.findRange(document, position.line, name);
      const existing = range ? parseExistingComponentText(document.getText(range)) : null;
      const inputs = isExistingComponentShape(existing) ? existing.inputs : undefined;
      return Object.entries(inputs ?? {}).map(([inputName, value]) => ({ name: inputName, value: displayValue(value) }));
    } catch (error) {
      this.logger.debug(`[ComponentInserter] Could not read existing inputs: ${error}`, 'ComponentBrowser');
      return [];
    }
  }

  private findRange(document: vscode.TextDocument, line: number, name: string): vscode.Range | null {
    const range = findComponentLineRange(document.getText(), line, name);
    if (!range) {
      this.logger.warn(`[ComponentInserter] Could not find component line for ${name}`, 'ComponentBrowser');
      return null;
    }
    return new vscode.Range(
      new vscode.Position(range.startLine, 0),
      new vscode.Position(range.endLine, range.endColumn),
    );
  }
}

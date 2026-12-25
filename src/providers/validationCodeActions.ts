/**
 * Quick fixes for the diagnostics the validation provider publishes.
 */

import * as vscode from 'vscode';
import { rankInputs } from '../core/validation/closestInputs';
import { planMissingInputsEdit } from '../core/validation/fixPlan';
import { splitDocumentLines } from '../core/validation/findings';
import { renderOptionValue } from './completionInputContext';
import { DIAGNOSTIC_SOURCE } from './findingToDiagnostic';
import { ALL_FIXES, buildFixAllEdit } from './fixAllEdit';
import { readDiagnosticMetadata } from './validationMetadata';
import type {
  ComponentUrlSchemeMetadata,
  InvalidInputValueMetadata,
  MissingRequiredInputMetadata,
  OutdatedComponentVersionMetadata,
  UnknownInputMetadata,
} from './validationMetadata';

export const SHOW_INPUT_SUGGESTIONS_COMMAND = 'gitlab-component-helper.showInputSuggestions';
const MAX_REPLACEMENT_SUGGESTIONS = 3;
const GITLAB_COMPONENTS_DOCS = 'https://docs.gitlab.com/ee/ci/components/';
const GITLAB_VARIABLES_DOCS = 'https://docs.gitlab.com/ee/ci/variables/predefined_variables.html';

function quickFix(title: string, diagnostic?: vscode.Diagnostic): vscode.CodeAction {
  const action = new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix);
  if (diagnostic) action.diagnostics = [diagnostic];
  return action;
}

function commandFix(title: string, command: string, args: unknown[] | undefined, diagnostic?: vscode.Diagnostic): vscode.CodeAction {
  const action = quickFix(title, diagnostic);
  action.command = { title, command, arguments: args };
  return action;
}

function replaceFix(
  document: vscode.TextDocument,
  diagnostic: vscode.Diagnostic,
  title: string,
  newText: string
): vscode.CodeAction {
  const action = quickFix(title, diagnostic);
  action.edit = new vscode.WorkspaceEdit();
  action.edit.replace(document.uri, diagnostic.range, newText);
  return action;
}

/** Replacement candidates, the clear suggestion first (when there is one), then the rest closest first. */
function rankedReplacements(metadata: UnknownInputMetadata): string[] {
  const others = metadata.availableInputs.filter(name => name !== metadata.unknownInput);
  const ranked = rankInputs(metadata.unknownInput, others);
  return metadata.suggestion ? [metadata.suggestion, ...ranked.filter(name => name !== metadata.suggestion)] : ranked;
}

function unknownInputFixes(
  document: vscode.TextDocument,
  diagnostic: vscode.Diagnostic,
  metadata: UnknownInputMetadata
): vscode.CodeAction[] {
  const candidates = rankedReplacements(metadata);
  // An input that isn't on a line of its own is marked by its whole line, which must not be replaced by a name.
  if (candidates.length === 0 || document.getText(diagnostic.range) !== metadata.unknownInput) return [];

  const replacements = candidates.slice(0, MAX_REPLACEMENT_SUGGESTIONS).map(name => {
    const isSuggestion = name === metadata.suggestion;
    const title = isSuggestion ? `Rename to '${name}'` : `Replace '${metadata.unknownInput}' with '${name}'`;
    const action = replaceFix(document, diagnostic, title, name);
    action.isPreferred = isSuggestion;
    return action;
  });
  if (candidates.length <= MAX_REPLACEMENT_SUGGESTIONS) return replacements;

  const showAllTitle = `Show all ${metadata.availableInputs.length} available inputs for '${metadata.componentName}'`;
  return [...replacements, commandFix(showAllTitle, SHOW_INPUT_SUGGESTIONS_COMMAND, [{
    type: 'replace',
    documentUri: document.uri.toString(),
    range: diagnostic.range,
    unknownInput: metadata.unknownInput,
    availableInputs: metadata.availableInputs,
    componentInputs: metadata.componentInputs,
    componentName: metadata.componentName,
  }], diagnostic)];
}

function missingInputFixes(
  document: vscode.TextDocument,
  diagnostic: vscode.Diagnostic,
  metadata: MissingRequiredInputMetadata,
  siblings: readonly MissingRequiredInputMetadata[]
): vscode.CodeAction[] {
  const planned = planMissingInputsEdit(splitDocumentLines(document.getText()), diagnostic.range.start.line, [metadata]);
  if (!planned) return [];

  const add = quickFix(`Add required input '${metadata.missingInput}'`, diagnostic);
  add.edit = new vscode.WorkspaceEdit();
  add.edit.insert(document.uri, new vscode.Position(planned.line, planned.startCol), planned.newText);
  add.isPreferred = true;

  const sameComponent = siblings.filter(sibling => sibling.componentUrl === metadata.componentUrl);
  if (sameComponent.length <= 1) return [add];

  const title = `Add all ${sameComponent.length} missing inputs for '${metadata.componentName}'`;
  return [add, commandFix(title, SHOW_INPUT_SUGGESTIONS_COMMAND, [{
    type: 'add',
    documentUri: document.uri.toString(),
    range: diagnostic.range,
    availableInputs: sameComponent.map(sibling => sibling.missingInput),
    componentName: metadata.componentName,
    missingInputs: sameComponent.map(sibling => ({
      name: sibling.missingInput,
      description: sibling.inputDescription || '',
      type: sibling.inputType || 'string',
      default: sibling.inputDefault,
      required: true,
    })),
  }])];
}

function invalidValueFixes(
  document: vscode.TextDocument,
  diagnostic: vscode.Diagnostic,
  metadata: InvalidInputValueMetadata
): vscode.CodeAction[] {
  if (metadata.suggestion === undefined) return [];
  // With a suggestion, the diagnostic range covers exactly the value.
  const action = replaceFix(document, diagnostic, `Change to '${metadata.suggestion}'`, renderOptionValue(metadata.suggestion));
  action.isPreferred = true;
  return [action];
}

function outdatedVersionFix(
  document: vscode.TextDocument,
  diagnostic: vscode.Diagnostic,
  metadata: OutdatedComponentVersionMetadata
): vscode.CodeAction {
  // The diagnostic range covers exactly the version ref, so replacing it bumps only the pinned version.
  const action = replaceFix(document, diagnostic, `Update to ${metadata.latestVersion}`, metadata.latestVersion);
  action.isPreferred = true;
  return action;
}

function removeSchemeFix(
  document: vscode.TextDocument,
  diagnostic: vscode.Diagnostic,
  metadata: ComponentUrlSchemeMetadata
): vscode.CodeAction {
  // The diagnostic range covers exactly the scheme, so deleting it leaves the reference GitLab expects.
  const action = replaceFix(document, diagnostic, `Remove '${metadata.scheme}'`, '');
  action.isPreferred = true;
  return action;
}

function unresolvedVariablesFixes(diagnostic: vscode.Diagnostic, isNonGitlabRepo: boolean): vscode.CodeAction[] {
  if (isNonGitlabRepo) {
    return [commandFix('GitLab Component Helper requires a GitLab repository', 'vscode.open', [vscode.Uri.parse(GITLAB_COMPONENTS_DOCS)], diagnostic)];
  }
  return [
    commandFix('Configure GitLab variables for development', 'workbench.action.openSettings', ['gitlabComponentHelper'], diagnostic),
    commandFix('Learn about GitLab CI/CD variables', 'vscode.open', [vscode.Uri.parse(GITLAB_VARIABLES_DOCS)]),
  ];
}

function fetchFailedFixes(diagnostic: vscode.Diagnostic, componentUrl: string): vscode.CodeAction[] {
  return [
    commandFix(`Retry fetching component from '${componentUrl}'`, 'workbench.action.reloadWindow', undefined, diagnostic),
    commandFix('Check component URL format', 'vscode.open', [vscode.Uri.parse(GITLAB_COMPONENTS_DOCS)]),
  ];
}

function authFailedFix(diagnostic: vscode.Diagnostic): vscode.CodeAction {
  const action = commandFix('Update GitLab token', 'gitlabComponentHelper.addProjectToken', undefined, diagnostic);
  action.isPreferred = true;
  return action;
}

function fixesForDiagnostic(
  document: vscode.TextDocument,
  diagnostic: vscode.Diagnostic,
  relevant: readonly vscode.Diagnostic[]
): vscode.CodeAction[] {
  const metadata = readDiagnosticMetadata(diagnostic);
  switch (metadata?.code) {
    case 'unknown-input':
      return unknownInputFixes(document, diagnostic, metadata);
    case 'missing-required-input': {
      const siblings = relevant.map(readDiagnosticMetadata).filter(
        (other): other is MissingRequiredInputMetadata => other?.code === 'missing-required-input'
      );
      return missingInputFixes(document, diagnostic, metadata, siblings);
    }
    case 'invalid-input-value':
      return invalidValueFixes(document, diagnostic, metadata);
    case 'outdated-component-version':
      return [outdatedVersionFix(document, diagnostic, metadata)];
    case 'component-url-scheme':
      return [removeSchemeFix(document, diagnostic, metadata)];
    case 'unresolved-variables':
      return unresolvedVariablesFixes(diagnostic, metadata.isNonGitlabRepo ?? false);
    case 'component-fetch-failed':
      return fetchFailedFixes(diagnostic, metadata.componentUrl);
    case 'component-auth-failed':
      return [authFailedFix(diagnostic)];
    default:
      return [];
  }
}

function fixAllQuickFix(document: vscode.TextDocument): vscode.CodeAction[] {
  const fixes = buildFixAllEdit(document, ALL_FIXES);
  if (!fixes || fixes.fixCount < 2) return [];

  const action = quickFix(`Fix all component issues in this file (${fixes.fixCount})`);
  action.edit = fixes.edit;
  return [action];
}

function overlaps(diagnostic: vscode.Diagnostic, range: vscode.Range): boolean {
  return diagnostic.range.contains(range.start) || diagnostic.range.contains(range.end) ||
    range.contains(diagnostic.range.start) || range.contains(diagnostic.range.end);
}

/** The quick fixes for this cursor or selection: per-diagnostic fixes first, then fix-all for the whole file. */
export function provideValidationCodeActions(
  document: vscode.TextDocument,
  range: vscode.Range | vscode.Selection,
  context: vscode.CodeActionContext
): vscode.CodeAction[] {
  const relevant = context.diagnostics.filter(d => d.source === DIAGNOSTIC_SOURCE && overlaps(d, range));
  if (relevant.length === 0) return [];

  const actions = [...relevant.flatMap(diagnostic => fixesForDiagnostic(document, diagnostic, relevant)), ...fixAllQuickFix(document)];
  const seenTitles = new Set<string>();
  return actions.filter(action => !seenTitles.has(action.title) && seenTitles.add(action.title));
}

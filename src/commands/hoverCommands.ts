import * as vscode from 'vscode';
import { getComponentService } from '../services/component';
import type { ComponentCacheManager } from '../services/cache/componentCacheManager';
import type { ComponentBrowserProvider } from '../providers/componentBrowserProvider';
import type { DetachableComponent } from '../providers/componentDetailsPanel';
import {
  buildVersionBumpEdit,
  isKnownVersion,
  isLineInRange,
  parseHoverTarget,
  type HoverTarget,
} from '../providers/hoverActions';
import { findOpenDocument } from './openDocumentGuard';
import { DETACH_HOVER_COMMAND, UPDATE_COMPONENT_VERSION_COMMAND } from '../providers/hoverContentBuilder';
import { findHoverComponent, loadComponentForDetails } from '../providers/hoverComponentLookup';
import type { GitLabYamlFragment } from '../types/gitlab-catalog';
import { Logger } from '../utils/logger';

const logger = Logger.getInstance();
const PANEL_FOCUS_DELAY_MS = 100;
const DEFAULT_VERSION = 'main';

/** Where the component lives on GitLab, from either the component or its include context. */
function resolveCoordinates(component: DetachableComponent) {
  return {
    gitlabInstance: component.gitlabInstance || component.context?.gitlabInstance,
    sourcePath: component.sourcePath || component.context?.path,
    name: component.name,
  };
}

/** A YAML fragment of the catalog (no `spec`) carries its docs on the fragment, so show those. */
async function enrichFromFragment(component: DetachableComponent, instance: string, path: string, version: string): Promise<DetachableComponent> {
  try {
    const catalog = await getComponentService().fetchCatalogData(instance, path, true, version);
    const fragment = catalog?.fragments?.find((candidate: GitLabYamlFragment) => candidate.name === component.name);
    if (!fragment) return component;
    return {
      ...component,
      name: fragment.name,
      description: fragment.description || component.description,
      summary: fragment.summary,
      usage: fragment.usage,
      notes: fragment.notes,
      rawYaml: fragment.rawYaml,
      gitlabInstance: instance,
      sourcePath: path,
      version,
    };
  } catch (error) {
    logger.debug(`[Extension] Fragment catalog fetch failed: ${error}`, 'Extension');
    return component;
  }
}

async function enrichFromGitLab(component: DetachableComponent, instance: string, path: string, version: string): Promise<DetachableComponent> {
  const service = getComponentService();
  const withFragment = await enrichFromFragment(component, instance, path, version);
  const fetched = await service.getComponentFromUrl(`https://${instance}/${path}/${component.name}@${version}`);
  if (!fetched) return withFragment;
  return { ...fetched, originalUrl: component.originalUrl, url: component.url || fetched.url };
}

/** Fill in the raw YAML and header metadata before the panel renders. Failing to enrich still opens the panel. */
async function enrichComponent(component: DetachableComponent, cacheManager: ComponentCacheManager): Promise<DetachableComponent> {
  try {
    const { gitlabInstance, sourcePath, name } = resolveCoordinates(component);
    if (!gitlabInstance || !sourcePath || !name) return component;

    const version = component.version || DEFAULT_VERSION;
    const cached = await cacheManager.fetchSpecificVersion(name, sourcePath, gitlabInstance, version);
    if (cached) return { ...cached, originalUrl: component.originalUrl, url: component.url };
    return await enrichFromGitLab(component, gitlabInstance, sourcePath, version);
  } catch (error) {
    logger.debug(`[Extension] Failed to enrich detached hover component: ${error}`, 'Extension');
    return component;
  }
}

/** The editor showing `document`, or a freshly opened one when none is visible (never just the active editor). */
async function editorForDocument(document: vscode.TextDocument): Promise<vscode.TextEditor> {
  const key = document.uri.toString();
  const visible = vscode.window.visibleTextEditors.find((editor) => editor.document.uri.toString() === key);
  return visible ?? vscode.window.showTextDocument(document, { preserveFocus: true });
}

async function detachHover(
  target: HoverTarget | null,
  cacheManager: ComponentCacheManager,
  getBrowser: () => ComponentBrowserProvider,
): Promise<void> {
  const document = target && findOpenDocument(target.documentUri);
  const found = target && document && (await loadComponentForDetails(target.documentUri, target.line));
  if (!target || !document || !found) {
    vscode.window.showErrorMessage('No component data available to detach');
    return;
  }
  logger.info(`[Extension] Detaching hover for component: ${found.name}`, 'Extension');

  const originalEditor = await editorForDocument(document);

  // Insert from the panel edits the hovered include in place, so carry where it is.
  const hoverContext = { documentUri: target.documentUri, position: { line: target.line, character: 0 } };
  const enriched = await enrichComponent({ ...found, _hoverContext: hoverContext }, cacheManager);
  await getBrowser().openDetailsPanel({ ...enriched, _hoverContext: hoverContext }, { detachedFrom: originalEditor });

  // Keep the original editor focused after the panel opens beside it.
  setTimeout(() => {
    void vscode.window.showTextDocument(originalEditor.document, { viewColumn: originalEditor.viewColumn, preserveFocus: false });
  }, PANEL_FOCUS_DELAY_MS);
}

/**
 * Bump the pinned version on a hovered include. The arguments come from a link in rendered markdown, so nothing is
 * trusted: the document must be open, the line must be a component include, and the version must already be cached.
 */
async function updateComponentVersion(documentUri: unknown, line: unknown, newVersion: unknown): Promise<void> {
  const target = parseHoverTarget(documentUri, line);
  const document = target && findOpenDocument(target.documentUri);
  if (!target || !document || typeof newVersion !== 'string') return;
  if (!isLineInRange(target.line, document.lineCount)) return;

  const lookup = await findHoverComponent(document, target.line);
  if (!lookup || !isKnownVersion(newVersion, lookup.availableVersions)) return;

  const edit = buildVersionBumpEdit(document.lineAt(target.line).text, target.line, newVersion);
  if (!edit) {
    vscode.window.showInformationMessage('This component is not pinned to an older release.');
    return;
  }
  const workspaceEdit = new vscode.WorkspaceEdit();
  workspaceEdit.replace(document.uri, new vscode.Range(edit.line, edit.startCol, edit.line, edit.endCol), edit.newText);
  // Version-check diagnostics refresh on document change, so the squiggle clears without a direct call.
  await vscode.workspace.applyEdit(workspaceEdit);
}

/** The command links the hover card carries: open the details panel, and bump a pinned version. */
export function registerHoverCommands(
  context: vscode.ExtensionContext,
  cacheManager: ComponentCacheManager,
  getBrowser: () => ComponentBrowserProvider,
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand(DETACH_HOVER_COMMAND, (documentUri?: unknown, line?: unknown) =>
      detachHover(parseHoverTarget(documentUri, line), cacheManager, getBrowser)),
    vscode.commands.registerCommand(UPDATE_COMPONENT_VERSION_COMMAND, updateComponentVersion),
  );
}

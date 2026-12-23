import * as vscode from 'vscode';
import type { ComponentCacheManager } from '../services/cache/componentCacheManager';
import { Logger } from '../utils/logger';
import { renderDocument } from '../webview/render';
import { LoadingView } from '../webview/views/LoadingView';
import { assetRoots, assetUri, createNonce } from '../webview/webviewHtml';
import { fetchContextSource } from './componentBrowserContextSource';
import { buildBrowserPayload, fatalPayload } from './componentBrowserPayload';
import { handleSetAlwaysUseLatest, handleSetDefaultVersion } from './componentBrowserPreferences';
import type { BrowserHostMessage, BrowserPayload } from './componentBrowserMessages';
import type { SourceGroup } from './componentBrowserTypes';
import { chooseComponentVersion, transformCachedComponentsToGroups } from './componentBrowserTransform';
import type { Component } from './componentDetector';
import { ComponentDetailsPanels, type DetachableComponent, type DetailsPanelOptions } from './componentDetailsPanel';
import { ComponentInserter } from './componentInserter';
import { readVersionPreferences } from './versionPreferenceSettings';

/** Where a component sits in the catalog: enough to find it in the cache again. */
interface ComponentRef {
  name: string;
  sourcePath: string;
  gitlabInstance: string;
  version?: string;
}

/** Narrow a webview-supplied value to a {@link ComponentRef}. */
function readComponentRef(value: unknown): ComponentRef | undefined {
  const record = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
  const { name, sourcePath, gitlabInstance, version } = record ?? {};
  if (typeof name !== 'string' || typeof sourcePath !== 'string' || typeof gitlabInstance !== 'string') {
    return undefined;
  }
  return { name, sourcePath, gitlabInstance, ...(typeof version === 'string' ? { version } : {}) };
}

/**
 * The Component Browser panel. One instance lives for the session: `show()` reveals the panel when it is already open,
 * and the document is set once, after which data reaches the webview only as messages, so a refresh never reloads it.
 */
export class ComponentBrowserProvider implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private originalEditor: vscode.TextEditor | undefined;
  private componentContext: { gitlabInstance?: string; path?: string } | undefined;
  /** What the webview last showed, resent when it is recreated after the panel was hidden. */
  private lastPayload: BrowserPayload | undefined;
  /** The full tree behind {@link lastPayload}, for the details and insert the webview asks for by name. */
  private lastSources: SourceGroup[] = [];
  private readonly logger = Logger.getInstance();
  private readonly inserter = new ComponentInserter();
  private readonly details: ComponentDetailsPanels;

  constructor(private readonly context: vscode.ExtensionContext, private readonly cacheManager: ComponentCacheManager) {
    this.details = new ComponentDetailsPanels(context, cacheManager, this.inserter, () => this.originalEditor);
  }

  /**
   * Open the browser, or reveal it when it is already open.
   *
   * @param componentContext A project to show first, from a hover or an include line, when it is not a configured source.
   */
  public async show(componentContext?: { gitlabInstance?: string; path?: string }): Promise<void> {
    this.originalEditor = vscode.window.activeTextEditor;
    this.componentContext = componentContext;
    if (componentContext) {
      this.logger.debug(`Browser received context: ${componentContext.gitlabInstance}/${componentContext.path}`, 'ComponentBrowser');
    }

    if (this.panel) {
      this.panel.reveal();
      if (componentContext) {
        await this.loadComponents(false);
      }
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      'gitlabComponentBrowser',
      'GitLab CI/CD Components',
      vscode.ViewColumn.Beside,
      // No `retainContextWhenHidden`: a hidden panel is torn down, and the page restores itself from `getState`.
      { enableScripts: true, localResourceRoots: assetRoots(this.context.extensionUri) },
    );
    this.panel = panel;
    panel.webview.html = this.getShellHtml(panel.webview);
    panel.onDidDispose(() => {
      this.panel = undefined;
      this.lastPayload = undefined;
    });
    panel.webview.onDidReceiveMessage(message => this.handleMessage(message));
  }

  /**
   * Open a details panel for a component, with the same document the browser's Details button uses.
   *
   * @param component The component, at the version to show.
   * @param options   `detachedFrom` for the hover entry point.
   * @returns         The panel.
   */
  public openDetailsPanel(component: DetachableComponent, options: DetailsPanelOptions = {}): Promise<vscode.WebviewPanel> {
    return this.details.open(component, options);
  }

  public dispose(): void {
    this.panel?.dispose();
  }

  private getShellHtml(webview: vscode.Webview): string {
    return renderDocument(LoadingView, {
      cspSource: webview.cspSource,
      nonce: createNonce(),
      styleUri: assetUri(webview, this.context.extensionUri, 'styles/componentBrowser.css').toString(),
      scriptUri: assetUri(webview, this.context.extensionUri, 'client/componentBrowser.js').toString(),
    });
  }

  private post(message: BrowserHostMessage): void {
    this.panel?.webview.postMessage(message);
  }

  private publish(payload: BrowserPayload): void {
    this.lastPayload = payload;
    this.post({ command: 'setData', payload });
  }

  private async handleMessage(message: { command?: string } & Record<string, unknown>): Promise<void> {
    switch (message?.command) {
      case 'ready':
        // The page mounts, or mounts again after the panel was hidden. Resend what it last showed; load on first use.
        return this.lastPayload ? this.publish(this.lastPayload) : this.loadComponents(false);
      case 'insertComponent': {
        const ref = readComponentRef(message.component);
        return ref && this.inserter.insert(ref, [], this.originalEditor);
      }
      case 'viewComponentDetails': {
        const ref = readComponentRef(message.component);
        return ref && this.showComponentDetails(ref);
      }
      case 'refreshComponents':
        return this.loadComponents(true);
      case 'updateCache':
        return this.runCacheOperation('Updating cache and fetching fresh data...', 'update the cache', () => this.cacheManager.updateCache());
      case 'resetCache':
        return this.resetCache();
      case 'openSettings':
        await vscode.commands.executeCommand('workbench.action.openSettings', 'gitlabComponentHelper.componentSources');
        return;
      case 'updateToken':
        await vscode.commands.executeCommand('gitlabComponentHelper.addProjectToken');
        return this.loadComponents(true);
      case 'setDefaultVersion':
        return handleSetDefaultVersion(message, this.logger);
      case 'setAlwaysUseLatest':
        return handleSetAlwaysUseLatest(message, this.logger);
      case 'fetchVersions': {
        const ref = readComponentRef({ ...message, name: message.componentName });
        const generation = typeof message.generation === 'number' ? message.generation : undefined;
        return ref && this.handleFetchVersions(ref, generation);
      }
    }
  }

  /**
   * Load the catalog and send it to the page.
   *
   * @param forceRefresh Re-fetch from GitLab first, rather than reading the cache.
   */
  private async loadComponents(forceRefresh: boolean): Promise<void> {
    if (!this.panel) {
      return;
    }
    this.post({ command: 'showLoading', message: forceRefresh ? 'Refreshing components...' : 'Loading components...' });

    try {
      if (forceRefresh) {
        await this.cacheManager.forceRefresh();
      } else {
        await this.cacheManager.ensureSourcesCurrent();
      }
      const groups = transformCachedComponentsToGroups(
        await this.cacheManager.getComponents(),
        (comp, reason) =>
          this.logger.warn(`[ComponentBrowser] Skipping component (${reason}): ${JSON.stringify(comp)}`, 'ComponentBrowser'),
        readVersionPreferences(),
      );
      const errors = Object.fromEntries(this.cacheManager.getSourceErrors());
      await this.addContextSource(groups);

      const configured = vscode.workspace.getConfiguration('gitlabComponentHelper').get<unknown[]>('componentSources', []);
      this.lastSources = groups;
      this.publish(buildBrowserPayload(groups, errors, configured.length));
    } catch (error) {
      this.logger.error(`[ComponentBrowser] Error in loadComponents: ${error}`, 'ComponentBrowser');
      this.publish(fatalPayload(error));
    }
  }

  /** Put the project a hover pointed at first, when it is not already among the sources. */
  private async addContextSource(groups: SourceGroup[]): Promise<void> {
    const { gitlabInstance, path } = this.componentContext ?? {};
    if (!gitlabInstance || !path) {
      return;
    }
    const known = groups.some(group => group.projects.some(p => p.gitlabInstance === gitlabInstance && p.path === path));
    if (known) {
      return;
    }
    try {
      const source = await fetchContextSource(gitlabInstance, path);
      if (source) {
        groups.unshift(source);
      }
    } catch (error) {
      // A context project that will not load must not stop the rest of the browser.
      this.logger.warn(`[ComponentBrowser] Failed to load context source: ${error}`, 'ComponentBrowser');
    }
  }

  private async resetCache(): Promise<void> {
    const confirmation = await vscode.window.showWarningMessage(
      'Are you sure you want to reset the cache? This will clear all cached components and force them to be re-downloaded.',
      { modal: true },
      'Reset Cache',
    );
    if (confirmation !== 'Reset Cache') {
      return;
    }
    await this.runCacheOperation('Resetting cache and clearing all data...', 'reset the cache', () => this.cacheManager.resetCache());
  }

  /** Run a cache operation with the page's progress bar showing, then reload; a failure shows as the page's error line. */
  private async runCacheOperation(progress: string, verb: string, operation: () => Promise<unknown>): Promise<void> {
    this.logger.info(`[ComponentBrowser] Request to ${verb} from browser`, 'ComponentBrowser');
    this.post({ command: 'showLoading', message: progress });
    try {
      await operation();
      await this.loadComponents(true);
    } catch (error) {
      this.logger.error(`[ComponentBrowser] Failed to ${verb}: ${error}`, 'ComponentBrowser');
      this.post({ command: 'showError', message: `Failed to ${verb}: ${error}` });
    }
  }

  /** The component, at a version, as the details panel wants it: from the tree already sent, else the cache. */
  private async resolveForDetails(ref: ComponentRef): Promise<Component | undefined> {
    const entry = this.lastSources
      .flatMap(source => source.projects)
      .flatMap(project => project.components)
      .find(c => c.name === ref.name && c.sourcePath === ref.sourcePath && c.gitlabInstance === ref.gitlabInstance)
      ?.versions.find(v => v.version === ref.version);
    if (entry) {
      return { ...entry, name: ref.name };
    }
    if (!ref.version) {
      return undefined;
    }
    return (await this.cacheManager.fetchSpecificVersion(ref.name, ref.sourcePath, ref.gitlabInstance, ref.version)) ?? undefined;
  }

  private async showComponentDetails(ref: ComponentRef): Promise<void> {
    const component = await this.resolveForDetails(ref);
    if (!component) {
      vscode.window.showErrorMessage(`Could not load details for ${ref.name}`);
      return;
    }
    await this.details.open(component);
  }

  private async handleFetchVersions(ref: ComponentRef, generation?: number): Promise<void> {
    const matches = (c: { name: string; sourcePath: string; gitlabInstance: string }) =>
      c.name === ref.name && c.sourcePath === ref.sourcePath && c.gitlabInstance === ref.gitlabInstance;

    try {
      const cached = (await this.cacheManager.getComponents()).find(matches);
      if (!cached) {
        throw new Error(`Component ${ref.name} not found in cache`);
      }
      await this.cacheManager.fetchComponentVersions(cached);
      const updated = (await this.cacheManager.getComponents()).find(matches);
      if (!updated) {
        throw new Error(`Updated component ${ref.name} not found`);
      }

      const versions = updated.availableVersions || [];
      const defaultVersion = chooseComponentVersion(versions, updated, readVersionPreferences(), updated.version || 'latest');
      this.post({
        command: 'versionsLoaded',
        generation,
        componentName: ref.name,
        sourcePath: ref.sourcePath,
        gitlabInstance: ref.gitlabInstance,
        versions,
        defaultVersion,
      });
      this.logger.debug(`[ComponentBrowser] Loaded ${versions.length} versions for ${ref.name}`, 'ComponentBrowser');
    } catch (error) {
      this.logger.error(`[ComponentBrowser] Error fetching versions for ${ref.name}: ${error}`, 'ComponentBrowser');
      this.post({
        command: 'versionsError',
        generation,
        componentName: ref.name,
        sourcePath: ref.sourcePath,
        gitlabInstance: ref.gitlabInstance,
        error: String(error),
      });
    }
  }
}

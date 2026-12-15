import * as vscode from 'vscode';
import type { ComponentCacheManager } from '../services/cache/componentCacheManager';
import { isVersionLookupShape } from '../services/component/versionLookupShape';
import { Logger } from '../utils/logger';
import { templateFileUrlForResolved } from '../utils/templateFileUrl';
import { renderDocument } from '../webview/render';
import { safeHttpUrl } from '../webview/safeUrl';
import type { DetailsComponent, DetailsHostMessage, DetailsLinks, DetailsState } from '../webview/ui/details/model';
import { assetRoots, assetUri, createNonce } from '../webview/webviewHtml';
import { ComponentDetailsView } from '../webview/views/ComponentDetailsView';
import { readInputSelections, type InputSelection } from './componentInputSelection';
import { ComponentInserter } from './componentInserter';
import type { Component } from './componentDetector';
import { resolveServerFqdn } from './componentDetector';
import type { HoverContext } from './hoverContentBuilder';

/**
 * Component shape carried through the detach-hover round trip. Adds the hover builder's location context so the message
 * handler can route inserts back to the include the hover was opened on.
 */
export type DetachableComponent = Component & { _hoverContext?: HoverContext };

/** A component as the details panel holds it: with the version list and monorepo tag template recovered from the cache. */
type PanelComponent = DetachableComponent & { availableVersions?: string[]; tagPattern?: string };

/** Per-entry-point behaviour for the details panel. */
export interface DetailsPanelOptions {
  /**
   * Set by the detached (hover) entry point to the editor the panel was opened from. Inserts go to that editor rather
   * than the Component Browser's, and the panel closes once an insert completes, as it is a one-shot view.
   */
  detachedFrom?: vscode.TextEditor;
}

/** What the browser's own panel inserts into, read when the user clicks Insert rather than when the panel opened. */
type EditorSource = () => vscode.TextEditor | undefined;

/** Largest snippet the copy button may put on the clipboard; a preview is a few lines, so more is not from the panel. */
const MAX_COPY_LENGTH = 20_000;

/** Fields the panel draws, copied from a component (which carries much more). */
function toDetailsComponent(component: PanelComponent): DetailsComponent {
  return {
    name: component.name,
    description: component.description || '',
    version: component.version || '',
    sourcePath: component.sourcePath || '',
    gitlabInstance: component.gitlabInstance || 'gitlab.com',
    originalUrl: component.originalUrl,
    parameters: component.parameters || [],
    summary: component.summary,
    usage: component.usage,
    notes: Array.isArray(component.notes) ? component.notes : [],
    rawYaml: component.rawYaml || '',
    tagPattern: component.tagPattern,
  };
}

function templateFileUrl(component: Component): string | undefined {
  if (!component.gitlabInstance || !component.sourcePath || !component.templatePath) {
    return undefined;
  }
  return templateFileUrlForResolved({
    gitlabInstance: component.gitlabInstance,
    projectPath: component.sourcePath,
    version: component.version,
    templatePath: component.templatePath,
  });
}

/** Links to offer: only `http(s)` URLs survive, since a publisher controls `documentationUrl`. */
function linksOf(component: Component): DetailsLinks {
  return {
    documentationUrl: safeHttpUrl(component.documentationUrl),
    templateFileUrl: safeHttpUrl(templateFileUrl(component)),
  };
}

/**
 * Opens and serves component details panels. The Component Browser's Details button and the hover's "Open in Detailed
 * View" both come through here, so both render the same document and speak the same protocol.
 */
export class ComponentDetailsPanels {
  private readonly logger = Logger.getInstance();

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly cacheManager: ComponentCacheManager,
    private readonly inserter: ComponentInserter,
    private readonly browserEditor: EditorSource,
  ) {}

  /**
   * Open a details panel for a component.
   *
   * @param component The component, at the version to show.
   * @param options   See {@link DetailsPanelOptions}.
   * @returns         The panel.
   */
  public async open(component: DetachableComponent, options: DetailsPanelOptions = {}): Promise<vscode.WebviewPanel> {
    const panel = vscode.window.createWebviewPanel(
      'gitlabComponentDetails',
      `Component: ${component.name}`,
      vscode.ViewColumn.Beside,
      { enableScripts: true, localResourceRoots: assetRoots(this.context.extensionUri) },
    );

    // The component arrives carrying only the selected version and none of the source settings; recover the full
    // version list and monorepo settings from the cache so the picker is complete and labelled.
    const active: PanelComponent = { ...component, ...(await this.lookup(component)) };
    const editor = options.detachedFrom ?? this.browserEditor();
    const hover = active._hoverContext;
    panel.webview.html = this.getHtml(panel.webview, active, {
      serverFqdn: editor ? await resolveServerFqdn(editor.document.uri) : undefined,
      initialInputs: hover ? await this.inserter.readExistingInputs(hover.documentUri, hover.position, active.name) : [],
    });
    this.register(panel, active, options);
    return panel;
  }

  /**
   * Recover a component's full version list and tag template from the cache. Best effort: an empty object when the
   * component is not cached or the read fails.
   *
   * @param component Identity to look up, by `name` plus its flat `sourcePath`/`gitlabInstance` or hover `context`.
   */
  private async lookup(component: {
    name: string;
    sourcePath?: string;
    gitlabInstance?: string;
    context?: { gitlabInstance: string; path: string };
  }): Promise<{ availableVersions?: string[]; tagPattern?: string }> {
    try {
      const sourcePath = component.sourcePath || component.context?.path;
      const gitlabInstance = component.gitlabInstance || component.context?.gitlabInstance;
      const cached = await this.cacheManager.getComponents();
      const match = cached.find(c =>
        c.name === component.name && c.sourcePath === sourcePath && c.gitlabInstance === gitlabInstance);
      return {
        ...(match?.availableVersions?.length ? { availableVersions: match.availableVersions } : {}),
        ...(match?.tagPattern ? { tagPattern: match.tagPattern } : {}),
      };
    } catch {
      return {};
    }
  }

  /**
   * The panel's document: its stylesheet and script, and its starting state as JSON.
   *
   * @param webview The panel's webview.
   * @param component The component to show, with the version list and tag template when known.
   * @param extras  What the host knows about the target file: its GitLab host, and the inputs already on the include.
   */
  private getHtml(
    webview: vscode.Webview,
    component: PanelComponent,
    extras: { serverFqdn?: string; initialInputs?: InputSelection[] } = {},
  ): string {
    const availableVersions = component.availableVersions || [component.version || 'main'];
    const state: DetailsState = {
      component: toDetailsComponent(component),
      availableVersions,
      versionsLoaded: availableVersions.length > 1,
      links: linksOf(component),
      serverFqdn: extras.serverFqdn,
      initialInputs: extras.initialInputs ?? [],
    };
    return renderDocument(ComponentDetailsView, {
      cspSource: webview.cspSource,
      nonce: createNonce(),
      styleUri: assetUri(webview, this.context.extensionUri, 'styles/componentDetails.css').toString(),
      scriptUri: assetUri(webview, this.context.extensionUri, 'client/componentDetails.js').toString(),
      name: component.name,
      state,
    });
  }

  /**
   * Handle a panel's messages.
   *
   * @param panel     The panel.
   * @param component The component being shown. A `versionChanged` round trip replaces it, so later messages act on the
   *                  version the user is looking at.
   * @param options   See {@link DetailsPanelOptions}.
   */
  private register(panel: vscode.WebviewPanel, component: PanelComponent, options: DetailsPanelOptions = {}): void {
    let active = component;
    const post = (message: DetailsHostMessage) => panel.webview.postMessage(message);

    panel.webview.onDidReceiveMessage(async message => {
      switch (message?.command) {
        case 'insertComponent':
          await this.handleInsert(panel, active, message, options);
          break;
        case 'fetchVersions':
          await this.handleFetchVersions(active, post);
          break;
        case 'openLink':
          await this.handleOpenLink(active, message.link);
          break;
        case 'copyText':
          if (typeof message.text === 'string' && message.text.length <= MAX_COPY_LENGTH) {
            await vscode.env.clipboard.writeText(message.text);
          }
          break;
        case 'versionChanged':
          active = await this.handleVersionChanged(active, message.selectedVersion, post);
          break;
      }
    });
  }

  private async handleInsert(
    panel: vscode.WebviewPanel,
    active: PanelComponent,
    message: { version?: unknown; inputs?: unknown },
    options: DetailsPanelOptions,
  ): Promise<void> {
    try {
      const version = typeof message.version === 'string' ? message.version : undefined;
      const selections = readInputSelections(message.inputs);
      let target: PanelComponent = active;
      if (version && version !== active.version) {
        if (!active.sourcePath || !active.gitlabInstance) {
          vscode.window.showErrorMessage('Cannot fetch version: component is missing source path or GitLab instance.');
          return;
        }
        const updated = await this.cacheManager.fetchSpecificVersion(
          active.name, active.sourcePath, active.gitlabInstance, version);
        if (!updated) {
          vscode.window.showErrorMessage(`Failed to fetch version ${version} of component ${active.name}`);
          return;
        }
        // Keep the reference as written, so a variable form like `${CI_SERVER_FQDN}/...` survives the version swap.
        target = { ...updated, originalUrl: active.originalUrl };
      }

      if (active._hoverContext) {
        const { documentUri, position } = active._hoverContext;
        await this.inserter.editInPlace(target, documentUri, position, selections);
      } else {
        await this.inserter.insert(target, selections, options.detachedFrom ?? this.browserEditor());
      }
      if (options.detachedFrom) {
        panel.dispose();
      }
    } catch (error) {
      this.logger.error(`[ComponentBrowser] Error inserting component from details panel: ${error}`, 'ComponentBrowser');
      vscode.window.showErrorMessage(`Error inserting component: ${error}`);
    }
  }

  private async handleFetchVersions(active: PanelComponent, post: (message: DetailsHostMessage) => void) {
    try {
      if (!isVersionLookupShape(active)) {
        throw new Error(`Cannot look up versions for ${active.name}: missing source path or GitLab instance.`);
      }
      const lookupTarget = active;
      const versions = await this.cacheManager.fetchComponentVersions(lookupTarget);
      post({ command: 'versionsLoaded', versions, currentVersion: lookupTarget.version });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.error(`[ComponentBrowser] Error fetching versions: ${reason}`, 'ComponentBrowser');
      post({ command: 'versionsError', error: reason });
    }
  }

  /**
   * Open a link the panel named. The webview never supplies the URL: the host resolves it from the component it holds
   * and validates it again, so a message from a compromised document cannot open anything the component metadata did
   * not already name. `openExternal` then applies VS Code's trusted-domain confirmation.
   */
  private async handleOpenLink(active: Component, link: unknown): Promise<void> {
    const target = link === 'documentation' ? active.documentationUrl : link === 'templateFile' ? templateFileUrl(active) : undefined;
    const url = safeHttpUrl(target);
    if (!url) {
      this.logger.warn(`[ComponentBrowser] Refused to open ${String(link)} link: not an http(s) URL`, 'ComponentBrowser');
      return;
    }
    await vscode.env.openExternal(vscode.Uri.parse(url, true));
  }

  private async handleVersionChanged(
    active: PanelComponent,
    selectedVersion: unknown,
    post: (message: DetailsHostMessage) => void,
  ): Promise<PanelComponent> {
    try {
      if (typeof selectedVersion !== 'string' || !active.sourcePath || !active.gitlabInstance) {
        vscode.window.showErrorMessage('Cannot change version: component is missing source path or GitLab instance.');
        return active;
      }
      const updated = await this.cacheManager.fetchSpecificVersion(
        active.name, active.sourcePath, active.gitlabInstance, selectedVersion);
      if (!updated) {
        post({ command: 'versionChangeError', error: `Failed to fetch details for version ${selectedVersion}` });
        return active;
      }
      // Carry forward what a cached version lacks: the documentation URL (it names the project, not a version), the
      // reference as written, the monorepo tag template, and the hover context so a later insert still edits in place.
      const next: PanelComponent = {
        ...updated,
        documentationUrl: active.documentationUrl,
        originalUrl: active.originalUrl,
        tagPattern: updated.tagPattern ?? active.tagPattern,
        _hoverContext: active._hoverContext,
      };
      post({ command: 'componentDetailsUpdated', component: toDetailsComponent(next), links: linksOf({ ...updated, documentationUrl: active.documentationUrl }) });
      return next;
    } catch (error) {
      this.logger.error(`[ComponentBrowser] Error fetching version details: ${error}`, 'ComponentBrowser');
      post({ command: 'versionChangeError', error: error instanceof Error ? error.message : String(error) });
      return active;
    }
  }
}

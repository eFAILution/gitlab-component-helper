import * as vscode from 'vscode';
import { getComponentService } from './services/component';
import { registerAddProjectTokenCommand } from './services/component/commands';
import { HoverProvider } from './providers/hoverProvider';
import { CompletionProvider } from './providers/completionProvider';
import { ComponentDocumentLinkProvider } from './providers/documentLinkProvider';
import type { ComponentBrowserProvider } from './providers/componentBrowserProvider';
import { detectIncludeComponent } from './providers/componentDetector';
import { getComponentCacheManager, flushComponentCache, type ComponentCacheManager } from './services/cache/componentCacheManager';
import { Logger } from './utils/logger';
import { ValidationProvider } from './providers/validationProvider';
import { registerFixAllProvider } from './providers/fixAllProvider';
import { registerComponentStatusBar } from './providers/componentStatusBar';
import { registerComponentCodeLens } from './providers/componentCodeLensProvider';
import { ShellCheckProvider } from './providers/shellCheckProvider';
import { isGitLabCIFile, invalidateFileGlobsCache } from './utils/gitlabCiFileMatcher';
import { setRuntime } from './core/runtime';
import { createVscodeConfig } from './adapters/vscode/config';
import { createVscodeSecrets } from './adapters/vscode/secrets';
import { createVscodeStorage } from './adapters/vscode/storage';
import { attachLoggerToSettings, createOutputChannelSink } from './adapters/vscode/logger';
import { createVscodeAuthPrompt } from './adapters/vscode/authPrompt';
import { registerMcpServerProvider } from './adapters/vscode/mcpDefinitionProvider';
import { registerCacheCommands } from './commands/cacheCommands';
import { registerDebugCommands } from './commands/debugCommands';
import { registerHoverCommands } from './commands/hoverCommands';
import { whenFirstCiFileAppears } from './ciActivation';
import { loadPanels } from './panelsLoader';

const CI_FILE_CONTEXT_KEY = 'gitlabComponentHelper.isCiFile';
const CONFIG_SECTION = 'gitlabComponentHelper';
const PROVIDER_LANGUAGES = [{ language: 'yaml' }, { language: 'shellscript' }];

/** The Component Browser, built (and its code loaded) the first time something needs it. One lives per session. */
function createBrowserHolder(context: vscode.ExtensionContext, cacheManager: ComponentCacheManager): () => ComponentBrowserProvider {
  let browser: ComponentBrowserProvider | undefined;
  return () => {
    if (!browser) {
      browser = new (loadPanels().ComponentBrowserProvider)(context, cacheManager);
      context.subscriptions.push(browser);
    }
    return browser;
  };
}

function registerBrowseCommand(
  context: vscode.ExtensionContext,
  cacheManager: ComponentCacheManager,
  getBrowser: () => ComponentBrowserProvider,
  logger: Logger,
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('gitlab-component-helper.browseComponents', async () => {
      void cacheManager.ensureInitialized();
      const editor = vscode.window.activeTextEditor;
      const component = editor && (await detectIncludeComponent(editor.document, editor.selection.active));
      const componentContext = component ? component.context : undefined;
      if (componentContext) {
        logger.debug(`[Extension] Found component context: ${componentContext.gitlabInstance}/${componentContext.path}`, 'Extension');
      }
      await getBrowser().show(componentContext);
    })
  );
}

function registerUpdateAllCommand(context: vscode.ExtensionContext, validationProvider: ValidationProvider, logger: Logger): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('gitlab-component-helper.updateAllComponentVersions', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showErrorMessage('Open a GitLab CI file to update component versions.');
        return;
      }
      try {
        const updated = await validationProvider.updateAllComponentVersions(editor.document);
        vscode.window.showInformationMessage(
          updated === 0
            ? 'All components are already on their latest version.'
            : `Updated ${updated} component${updated === 1 ? '' : 's'} to the latest version.`
        );
      } catch (error) {
        logger.error(`[Extension] Failed to update component versions: ${error}`, 'Extension');
        vscode.window.showErrorMessage(`Failed to update component versions: ${error}`);
      }
    })
  );
}

/**
 * Keep the `gitlabComponentHelper.isCiFile` context key in sync with `isGitLabCIFile` so the editor context menu shows
 * the Browse Components command on exactly the files the providers activate on, and re-validate when the user changes
 * the additional file globs.
 */
function registerCiFileTracking(context: vscode.ExtensionContext, validationProvider: ValidationProvider, logger: Logger): void {
  const updateCiFileContext = (editor: vscode.TextEditor | undefined): void => {
    const isCi = editor ? isGitLabCIFile(editor.document) : false;
    vscode.commands.executeCommand('setContext', CI_FILE_CONTEXT_KEY, isCi);
  };
  updateCiFileContext(vscode.window.activeTextEditor);
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(updateCiFileContext),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (!e.affectsConfiguration(`${CONFIG_SECTION}.additionalFileGlobs`)) return;
      logger.info('[Extension] additionalFileGlobs setting changed, re-validating open documents', 'Extension');
      invalidateFileGlobsCache();
      validationProvider.revalidateOpenDocuments();
      updateCiFileContext(vscode.window.activeTextEditor);
    })
  );
}

function registerSettingsListeners(context: vscode.ExtensionContext, cacheManager: ComponentCacheManager, logger: Logger): void {
  context.subscriptions.push(
    // Refetch every source when the configured sources change.
    vscode.workspace.onDidChangeConfiguration(e => {
      if (!e.affectsConfiguration(`${CONFIG_SECTION}.componentSources`)) return;
      logger.debug('[ComponentCache] Configuration changed, forcing refresh...', 'ComponentCache');
      cacheManager.forceRefresh().catch(error => {
        logger.warn(`[ComponentCache] Error during config refresh: ${error}`, 'ComponentCache');
      });
    })
  );
}

function registerLanguageProviders(context: vscode.ExtensionContext): void {
  const documentLinkProvider = new ComponentDocumentLinkProvider();
  context.subscriptions.push(
    vscode.languages.registerHoverProvider(PROVIDER_LANGUAGES, new HoverProvider()),
    // `@` triggers version completions.
    vscode.languages.registerCompletionItemProvider(PROVIDER_LANGUAGES, new CompletionProvider(), ':', ' ', '@'),
    // `component:` URLs (including those using GitLab variables like $CI_SERVER_FQDN) become clickable links.
    documentLinkProvider,
    vscode.languages.registerDocumentLinkProvider([{ language: 'yaml' }], documentLinkProvider)
  );
  // Re-request links for editors already open at activation instead of keeping the result from their first render.
  queueMicrotask(() => documentLinkProvider.refresh());
}

function registerMcpProvider(context: vscode.ExtensionContext, logger: Logger): void {
  // Offer the bundled MCP server to Copilot Chat and other in-editor MCP clients. Never let it fail activation.
  try {
    const registration = registerMcpServerProvider(context, getComponentService());
    if (registration) context.subscriptions.push(registration);
  } catch (error) {
    logger.error(`[Extension] Could not register the MCP server: ${error}`, 'Extension');
  }
}

/**
 * Registers providers and commands and nothing else. The cache loads, and the network is used, only once a GitLab CI
 * file shows up or a command needs components. The panel code loads on first use (`panelsLoader`).
 */
export function activate(context: vscode.ExtensionContext): void {
  // Install the VS Code ports before anything reads settings, secrets, storage, or logs.
  setRuntime({
    config: createVscodeConfig(),
    secrets: createVscodeSecrets(context.secrets),
    storage: createVscodeStorage(context.globalState),
    log: createOutputChannelSink(),
    authPrompt: createVscodeAuthPrompt((instance, token) => getComponentService().setTokenForProject(instance, token)),
  });
  const logger = Logger.getInstance();
  context.subscriptions.push(attachLoggerToSettings(logger));
  logger.info(`[Extension] GitLab Component Helper is activating (VS Code ${vscode.version})`, 'Extension');
  logger.debugLazy(() => `[Extension] Extension path: ${context.extensionPath}`, 'Extension');

  try {
    const cacheManager = getComponentCacheManager();
    context.subscriptions.push(cacheManager);
    const getBrowser = createBrowserHolder(context, cacheManager);
    const service = getComponentService();
    context.subscriptions.push(service);

    registerSettingsListeners(context, cacheManager, logger);
    registerLanguageProviders(context);
    registerAddProjectTokenCommand(context, service);
    registerMcpProvider(context, logger);
    registerBrowseCommand(context, cacheManager, getBrowser, logger);
    registerCacheCommands(context, cacheManager);
    registerDebugCommands(context, cacheManager);
    registerHoverCommands(context, cacheManager, getBrowser);

    const validationProvider = new ValidationProvider(context);
    registerUpdateAllCommand(context, validationProvider, logger);
    registerFixAllProvider(context);
    registerComponentStatusBar(context);
    registerComponentCodeLens(context);
    registerCiFileTracking(context, validationProvider, logger);
    new ShellCheckProvider(context);

    whenFirstCiFileAppears(context, () => {
      logger.debug('[Extension] First GitLab CI file seen, loading the component cache', 'Extension');
      void cacheManager.ensureInitialized();
    });
    logger.info('[Extension] Activation completed', 'Extension');
  } catch (error) {
    logger.error(`[Extension] ERROR during activation: ${error}`, 'Extension');
    logger.error(`[Extension] Stack trace: ${error instanceof Error ? error.stack : 'No stack trace'}`, 'Extension');
    throw error; // Re-throw to ensure VS Code knows activation failed
  }
}

/** Write any cache update still waiting on the debounce before the host shuts down. */
export function deactivate(): Promise<void> {
  return flushComponentCache();
}

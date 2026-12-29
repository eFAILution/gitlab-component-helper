import * as vscode from 'vscode';
import { getComponentService } from '../services/component';
import { getBranchRefresher } from '../services/cache/branchRefresher';
import { getComponentCacheManager } from '../services/cache/componentCacheManager';
import { Component } from '../types/git-component';
import { Logger } from '../utils/logger';
import { createReferenceResolver } from './componentDetector';
import { isGitLabCIFile } from '../utils/gitlabCiFileMatcher';
import { resolveLocalIncludeOutcome } from './localComponentResolver';
import { provideValidationCodeActions, SHOW_INPUT_SUGGESTIONS_COMMAND } from './validationCodeActions';
import { showInputSuggestionsQuickPick } from './inputSuggestionsQuickPick';
import { splitDocumentLines } from '../core/validation/findings';
import { includeBlockSignature } from '../core/validation/includeBlockSignature';
import { findingToDiagnostic } from './findingToDiagnostic';
import { validateIncludes, type ComponentLookupPort } from '../core/validation/validateIncludes';
import {
    checkComponentVersions,
    computeOutdatedRefs,
    outdatedRefRange,
    type VersionCheckInput,
} from '../core/validation/versionFindings';
import { publishedDiagnosticsVersions, versionSetKey } from './diagnosticsVersions';
import { buildVersionLookup, findCacheEntry, findComponentInCache, parseComponentRef } from '../core/validation/componentLookup';

export class ValidationProvider implements vscode.CodeActionProvider {
    private diagnosticCollection: vscode.DiagnosticCollection;
    // Separate collection for "newer component version available" warnings. Kept apart from input/structure
    // diagnostics so the on-save version check and the on-edit input validation never clobber each other's
    // squiggles (VS Code merges diagnostics across collections natively).
    private versionDiagnostics: vscode.DiagnosticCollection;
    private logger = Logger.getInstance();
    private cacheManager = getComponentCacheManager();
    private validationTimeouts = new Map<string, NodeJS.Timeout>(); // Throttle validation per document
    // The include-block signature of each document's last published pass, so an edit that leaves it alone skips the pass.
    private lastPassSignatures = new Map<string, string>();

    constructor(context: vscode.ExtensionContext) {
        this.logger.debug('[ValidationProvider] Constructor called - initializing validation provider', 'ValidationProvider');

        // Test logger configuration
        const config = vscode.workspace.getConfiguration('gitlabComponentHelper');
        const logLevel = config.get<string>('logLevel', 'INFO');
        this.logger.info(`[ValidationProvider] Logger test - current log level: ${logLevel}`, 'ValidationProvider');
        this.logger.debug('[ValidationProvider] Logger DEBUG test - if you see this, debug logging is working', 'ValidationProvider');

        this.diagnosticCollection = vscode.languages.createDiagnosticCollection('gitlab-component-helper');
        context.subscriptions.push(this.diagnosticCollection);

        this.versionDiagnostics = vscode.languages.createDiagnosticCollection('gitlab-component-versions');
        context.subscriptions.push(this.versionDiagnostics);

        // Register code action provider for the languages the providers run against.
        this.logger.debug('[ValidationProvider] Registering code action provider for yaml and shellscript', 'ValidationProvider');
        context.subscriptions.push(
            vscode.languages.registerCodeActionsProvider(
                [
                    { language: 'yaml' },
                    { language: 'shellscript' },
                ],
                this,
                {
                    providedCodeActionKinds: [vscode.CodeActionKind.QuickFix]
                }
            )
        );

        this.logger.debug('[ValidationProvider] Registering document event listeners', 'ValidationProvider');
        context.subscriptions.push(
            vscode.workspace.onDidOpenTextDocument(doc => {
                this.validate(doc, { force: true });
                // Version checks hit the GitLab tags API, so they run on open/save rather than on every keystroke.
                this.checkComponentVersions(doc);
            }),
            vscode.workspace.onDidChangeTextDocument(e => {
                this.scheduleValidation(e.document);
            }),
            vscode.workspace.onDidSaveTextDocument(doc => this.checkComponentVersions(doc)),
            vscode.workspace.onDidCloseTextDocument(doc => {
                const documentId = doc.uri.toString();
                // Clear any pending validation timeouts
                const existingTimeout = this.validationTimeouts.get(documentId);
                if (existingTimeout) {
                    clearTimeout(existingTimeout);
                    this.validationTimeouts.delete(documentId);
                }
                this.lastPassSignatures.delete(documentId);
                publishedDiagnosticsVersions.forget(documentId);
                publishedDiagnosticsVersions.forget(versionSetKey(documentId));
                this.diagnosticCollection.delete(doc.uri);
                this.versionDiagnostics.delete(doc.uri);
            })
        );

        // A newly-saved token can turn a `component-auth-failed` (or generic fetch failure) into a
        // successful fetch, so re-run validation on open documents to clear the stale diagnostics.
        this.logger.debug('[ValidationProvider] Subscribing to token changes', 'ValidationProvider');
        context.subscriptions.push(
            getComponentService().onDidChangeToken(() => {
                this.logger.debug('[ValidationProvider] Token changed - revalidating open documents', 'ValidationProvider');
                this.revalidateOpenDocuments();
            })
        );

        context.subscriptions.push(
            getBranchRefresher().onDidChangeInputs(() => {
                this.logger.debug('[ValidationProvider] A branch moved - revalidating open documents', 'ValidationProvider');
                this.revalidateOpenDocuments();
            })
        );

        // Register command for showing input suggestions
        this.logger.debug('[ValidationProvider] Registering input suggestion commands', 'ValidationProvider');
        context.subscriptions.push(
            vscode.commands.registerCommand(SHOW_INPUT_SUGGESTIONS_COMMAND, showInputSuggestionsQuickPick)
        );

        this.logger.debug('[ValidationProvider] Validating currently open documents', 'ValidationProvider');
        this.revalidateOpenDocuments();

        this.logger.debug('[ValidationProvider] Initialization complete', 'ValidationProvider');
    }

    public revalidateOpenDocuments(): void {
        vscode.workspace.textDocuments.filter(doc => isGitLabCIFile(doc)).forEach(doc => {
            this.logger.debug(`[ValidationProvider] Found open GitLab CI document: ${doc.fileName} (${doc.languageId})`, 'ValidationProvider');
            this.validate(doc, { force: true });
            this.checkComponentVersions(doc);
        });
    }

    /**
     * Only the working-tree copy of a file should carry diagnostics. In a diff view the source (left) panel is a
     * read-only document under a VCS scheme (`git`, `gitlens`, `pr`, …) sharing the same `fsPath` as the working-tree
     * document, so validating both makes the squiggles appear on both panels. Restricting to the `file` scheme keeps
     * diagnostics on the editable (right) panel only.
     *
     * @param document - The text document a provider is about to validate.
     * @returns `true` if the document is the editable working-tree copy (`file` scheme); `false` for diff-source and
     *   other non-`file` documents that should not receive diagnostics.
     */
    private isDiagnosableDocument(document: vscode.TextDocument): boolean {
        return document.uri.scheme === 'file';
    }

    /**
     * @param options.force Run even when the include block is unchanged since the last published pass. Set for
     *   explicit revalidation (open, token change), where outside state may have changed; edits leave it off.
     */
    private async validate(document: vscode.TextDocument, options: { force?: boolean } = {}) {
        this.logger.debug(`[ValidationProvider] validate() called for: ${document.fileName}, languageId: ${document.languageId}`, 'ValidationProvider');

        if (!this.isDiagnosableDocument(document)) {
            this.logger.debug(`[ValidationProvider] Skipping validation - non-file URI scheme: ${document.uri.scheme}`, 'ValidationProvider');
            return;
        }

        if (!isGitLabCIFile(document)) {
            this.logger.debug(`[ValidationProvider] Skipping validation - not a supported file type`, 'ValidationProvider');
            return;
        }

        const validatedVersion = document.version;
        const text = document.getText();
        const signature = includeBlockSignature(splitDocumentLines(text));
        const documentId = document.uri.toString();
        if (!options.force && this.lastPassSignatures.get(documentId) === signature) {
            this.logger.debug(`[ValidationProvider] Skipping validation - include block unchanged for ${document.fileName}`, 'ValidationProvider');
            return;
        }

        this.logger.debug(`[ValidationProvider] Validating ${document.fileName}`, 'ValidationProvider');
        const findings = await validateIncludes({
            text,
            file: document.uri.fsPath,
            resolveReference: createReferenceResolver(document.uri),
            components: this.componentLookup,
            resolveLocalInclude: localPath => resolveLocalIncludeOutcome(localPath, document),
        });

        // A slow pass on a half-typed ref would overwrite the newer pass; the edit already scheduled one for this text.
        if (document.version !== validatedVersion) {
            this.logger.debug(`[ValidationProvider] Discarding stale findings for ${document.fileName} (v${validatedVersion}, now v${document.version})`, 'ValidationProvider');
            // A forced pass that is dropped must not leave the old signature behind, or the next pass would skip as unchanged.
            this.lastPassSignatures.delete(documentId);
            return;
        }

        this.logger.debug(`[ValidationProvider] Created ${findings.length} total diagnostics for ${document.fileName}`, 'ValidationProvider');
        this.diagnosticCollection.set(document.uri, findings.map(findingToDiagnostic));
        publishedDiagnosticsVersions.record(documentId, validatedVersion);
        this.lastPassSignatures.set(documentId, signature);
    }

    /** How validation finds components: the cache first, then GitLab (caching what it fetches). */
    private readonly componentLookup: ComponentLookupPort = {
        findCached: url => this.findComponentInCache(url),
        fetch: url => this.fetchComponent(url),
    };

    /**
     * Fetch a component and add it to the cache, keyed by the parseable URL every lookup compares against. When
     * GitLab has no such component, the `gitlab.example.com` example URLs from the docs get a mock component so they
     * can be used to try validation.
     */
    private async fetchComponent(expandedUrl: string): Promise<Component | null> {
        const fetchedComponent = await getComponentService().getComponentFromUrl(expandedUrl);
        if (fetchedComponent?.fetchFailure) {
            return null;
        }
        if (fetchedComponent) {
            this.addComponentToCache(expandedUrl, fetchedComponent);
            return fetchedComponent;
        }
        if (!this.isExampleMockComponentUrl(expandedUrl)) {
            return null;
        }
        this.logger.debug(`[ValidationProvider] Creating mock component for testing: ${expandedUrl}`, 'ValidationProvider');
        return {
            name: 'mock-component',
            description: 'Mock component for testing validation',
            parameters: [
                { name: 'valid_input', description: 'A valid input parameter', required: true, type: 'string' },
                { name: 'optional_input', description: 'An optional input parameter', required: false, type: 'string' },
                { name: 'number_input', description: 'A number input parameter', required: false, type: 'number' }
            ],
            version: '1.0.0',
            source: expandedUrl,
            context: {
                gitlabInstance: 'gitlab.example.com',
                path: 'my-group/my-component'
            }
        };
    }

    private isExampleMockComponentUrl(componentUrl: string): boolean {
        try {
            const parsed = new URL(componentUrl);
            const isExampleHost = parsed.hostname === 'gitlab.example.com';
            const hasExpectedPath = parsed.pathname.includes('/my-group/my-component');
            return isExampleHost || hasExpectedPath;
        } catch {
            // Fallback for malformed input in tests.
            return componentUrl.includes('my-group/my-component');
        }
    }

    /**
     * Re-validate a document after an edit, throttled to coalesce rapid keystrokes.
     *
     * Every edit to a GitLab CI file schedules a full pass: diagnostics depend on the whole document (an input edit
     * can resolve or raise a component-level error several lines away), so the change must be re-checked as a whole
     * rather than judged "relevant" by its surrounding lines. {@link validate} cheaply skips files that aren't GitLab
     * CI files or carry no `include`, and the 300ms throttle keeps typing responsive.
     */
    private scheduleValidation(document: vscode.TextDocument): void {
        if (!this.isDiagnosableDocument(document) || !isGitLabCIFile(document)) {
            return;
        }

        const documentId = document.uri.toString();
        const existingTimeout = this.validationTimeouts.get(documentId);
        if (existingTimeout) {
            clearTimeout(existingTimeout);
        }

        this.validationTimeouts.set(documentId, setTimeout(() => {
            this.logger.debug(`[ValidationProvider] Throttled validation triggered for ${document.fileName}`, 'ValidationProvider');
            this.validate(document);
            this.validationTimeouts.delete(documentId);
        }, 300)); // 300ms delay to allow user to finish typing
    }

    /** Quick fixes for the diagnostics at the cursor, plus fix-all for the file. */
    public provideCodeActions(
        document: vscode.TextDocument,
        range: vscode.Range | vscode.Selection,
        context: vscode.CodeActionContext
    ): vscode.CodeAction[] {
        return provideValidationCodeActions(document, range, context);
    }

    /**
     * Find a component in the cache by URL
     */
    private async findComponentInCache(componentUrl: string): Promise<Component | null> {
        try {
            const components = await this.cacheManager.getComponents();
            const entry = findCacheEntry(components, componentUrl);
            // Not awaited, so the findings don't wait on GitLab. When a moved branch changes the inputs, onDidChangeInputs reruns them.
            if (entry) void getBranchRefresher().refresh(entry);
            return findComponentInCache(components, componentUrl);
        } catch (error) {
            this.logger.debug(`[ValidationProvider] Error searching cache: ${error}`, 'ValidationProvider');
            return null;
        }
    }

    /**
     * Add a component to the cache
     */
    private addComponentToCache(componentUrl: string, component: Component): void {
        try {
            if (!parseComponentRef(componentUrl) || !component.context) {
                return;
            }

            this.cacheManager.addDynamicComponent({
                name: component.name,
                description: component.description,
                parameters: component.parameters,
                source: component.source || '',
                sourcePath: component.context.path,
                gitlabInstance: component.context.gitlabInstance,
                version: component.version || 'main',
                url: componentUrl,
                templatePath: component.templatePath,
                cachedAt: Date.now()
            });

            this.logger.debug(`[ValidationProvider] Added component to cache: ${component.name}`, 'ValidationProvider');
        } catch (error) {
            this.logger.debug(`[ValidationProvider] Error adding component to cache: ${error}`, 'ValidationProvider');
        }
    }

    /**
     * Recompute the "newer version available" diagnostics for a document and publish them to the dedicated version
     * diagnostic collection. Runs on open/save (not on every keystroke) since it queries the GitLab tags API; the
     * per-project tag cache keeps repeated runs cheap. No-op — and clears existing markers — when the feature is
     * disabled or the document isn't a GitLab CI file.
     *
     * @param document The document to check.
     */
    private async checkComponentVersions(document: vscode.TextDocument): Promise<void> {
        if (!this.isDiagnosableDocument(document) || !isGitLabCIFile(document)) {
            return;
        }

        const checkedVersion = document.version;
        const findings = await checkComponentVersions(this.versionCheckInput(document));
        // The fetch is slow; refs it found for older text would be placed on lines that have since moved.
        if (document.version !== checkedVersion) {
            this.logger.debug(`[ValidationProvider] Discarding stale version check for ${document.fileName}`, 'ValidationProvider');
            return;
        }
        if (!findings) {
            this.versionDiagnostics.delete(document.uri);
            publishedDiagnosticsVersions.forget(versionSetKey(document.uri.toString()));
            return;
        }

        this.versionDiagnostics.set(document.uri, findings.map(findingToDiagnostic));
        publishedDiagnosticsVersions.record(versionSetKey(document.uri.toString()), checkedVersion);
        this.logger.debug(`[ValidationProvider] ${findings.length} outdated-version diagnostics for ${document.fileName}`, 'ValidationProvider');
    }

    /** The version check's view of a document. One resolver per call, so git lookups happen at most once. */
    private versionCheckInput(document: vscode.TextDocument): VersionCheckInput {
        return {
            text: document.getText(),
            file: document.uri.fsPath,
            resolveReference: createReferenceResolver(document.uri),
            fetchVersions: baseUrl => this.fetchVersionsForBaseUrl(baseUrl),
        };
    }

    /**
     * Fetch the available version refs (tags + branches) for a component's base URL via the shared per-project
     * version cache. Reuses a cached component when one is known (so monorepo tag-pattern scoping applies),
     * otherwise builds a minimal lookup from the parsed URL.
     *
     * @param baseUrl The component base URL (no `@version`).
     * @returns The available refs, or `undefined` when the URL can't be parsed or the fetch fails.
     */
    private async fetchVersionsForBaseUrl(baseUrl: string): Promise<string[] | undefined> {
        try {
            const lookup = await buildVersionLookup(() => this.cacheManager.getComponents(), baseUrl);
            return lookup && await this.cacheManager.fetchComponentVersions(lookup);
        } catch (error) {
            this.logger.debug(`[ValidationProvider] Could not fetch versions for ${baseUrl}: ${error}`, 'ValidationProvider');
            return undefined;
        }
    }

    /**
     * Bump every outdated component in `document` to its latest stable version in a single edit. Backs the
     * "Update all component versions to latest" command.
     *
     * @param document The document to update.
     * @returns The number of component refs updated (0 when everything is already current).
     */
    public async updateAllComponentVersions(document: vscode.TextDocument): Promise<number> {
        const findings = await computeOutdatedRefs(this.versionCheckInput(document));
        if (findings.length === 0) {
            return 0;
        }

        const edit = new vscode.WorkspaceEdit();
        for (const finding of findings) {
            const { line, startCol, endCol } = outdatedRefRange(finding);
            edit.replace(document.uri, new vscode.Range(line, startCol, line, endCol), finding.latestVersion);
        }
        await vscode.workspace.applyEdit(edit);

        // Refresh markers so the just-fixed squiggles clear immediately.
        await this.checkComponentVersions(document);
        return findings.length;
    }
}

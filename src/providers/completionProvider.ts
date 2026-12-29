import * as vscode from 'vscode';
import { createReferenceResolver, getComponentUnderCursor, resolveServerFqdn } from './componentDetector';
import { getBranchRefresher } from '../services/cache/branchRefresher';
import { getComponentCacheManager } from '../services/cache/componentCacheManager';
import { provideGitLabVariableCompletions } from './gitlabVariableCompletions';
import { buildComponentReference, parseVersionCompletionPrefix } from '../utils/componentReference';
import { Logger } from '../utils/logger';
import { isGitLabCIFile } from '../utils/gitlabCiFileMatcher';
import { resolveLocalComponent } from './localComponentResolver';
import { chooseComponentVersion } from './componentBrowserTransform';
import { readVersionPreferences } from './versionPreferenceSettings';
import { buildComponentDocsMarkdown } from './componentDocsMarkdown';
import { buildComponentInsertSnippet } from './componentInsertSnippet';
import { buildVersionItemModels, versionsInUse, type VersionItemModel } from './versionCompletionModel';
import { findCompletionInputContextAtLine, buildInputInsertValue, renderOptionValue, allowedValuesFor } from './completionInputContext';
import { getComponentService } from '../services/component';
import { parseComponentIdentity, findCachedComponentVersion, findAnyCachedComponentVersion } from '../utils/cachedComponentLookup';
import type { ComponentIdentity } from '../utils/cachedComponentLookup';
import type { Component, ComponentParameter } from '../types/git-component';

/** What a component row needs to build its documentation when the user lands on it. */
interface ComponentDocsSource {
  description: string;
  parameters: ComponentParameter[];
}

const VERSION_KIND: Record<VersionItemModel['kind'], vscode.CompletionItemKind> = {
  tag: vscode.CompletionItemKind.Constant,
  branch: vscode.CompletionItemKind.Reference,
};

export class CompletionProvider implements vscode.CompletionItemProvider {
  private logger = Logger.getInstance();
  // Docs are built in resolveCompletionItem. VS Code hands back the same item instance, so the source stays here
  // rather than on the item, and goes away with the item.
  private readonly docsSources = new WeakMap<vscode.CompletionItem, ComponentDocsSource>();

  public resolveCompletionItem(
    item: vscode.CompletionItem,
    token: vscode.CancellationToken,
  ): vscode.CompletionItem {
    const source = this.docsSources.get(item);
    if (!source || item.documentation || token.isCancellationRequested) {
      return item;
    }
    const markdown = buildComponentDocsMarkdown(source);
    if (markdown) {
      item.documentation = new vscode.MarkdownString(markdown);
    }
    return item;
  }

  public async provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken,
    _context: vscode.CompletionContext
  ): Promise<vscode.CompletionItem[] | vscode.CompletionList | null> {
    // First check if this is a GitLab CI file
    if (!isGitLabCIFile(document)) {
      this.logger.debug(`[CompletionProvider] Skipping completion for non-GitLab CI file: ${document.fileName} (language: ${document.languageId})`, 'CompletionProvider');
      return null;
    }

    const linePrefix = document.lineAt(position.line).text.substr(0, position.character);

    this.logger.debug(`[CompletionProvider] Triggered at line ${position.line + 1}, character ${position.character}`, 'CompletionProvider');
    this.logger.debug(`[CompletionProvider] File: ${document.fileName} (language: ${document.languageId})`, 'CompletionProvider');
    this.logger.debug(`[CompletionProvider] Line prefix: "${linePrefix}"`, 'CompletionProvider');

    // Check for component input completions first (highest priority)
    const inputCompletions = await this.provideComponentInputCompletions(document, position);
    if (token.isCancellationRequested) {
      return null;
    }
    if (inputCompletions && inputCompletions.length > 0) {
      this.logger.debug(`[CompletionProvider] Providing ${inputCompletions.length} component input completions`, 'CompletionProvider');
      return inputCompletions;
    }

    // Check for version completions after @
    this.logger.debug(`[CompletionProvider] Checking for version pattern in line prefix: "${linePrefix}"`, 'CompletionProvider');
    const versionMatch = parseVersionCompletionPrefix(linePrefix);
    this.logger.debug(`[CompletionProvider] Version regex match result: ${versionMatch ? 'MATCHED' : 'NO MATCH'}`, 'CompletionProvider');
    if (versionMatch) {
      this.logger.debug(`[CompletionProvider] Detected version completion request after @`, 'CompletionProvider');
      return this.provideVersionCompletions(document, linePrefix, position, token);
    }

    // Suggest components after "component: "
    if (linePrefix.trim().endsWith('component:') || linePrefix.trim().endsWith('component: ')) {
      this.logger.debug(`[CompletionProvider] Detected component completion request`, 'CompletionProvider');
      return this.provideComponentCompletions(document, position, token);
    }

    // Detect if we're in a component and suggest parameters
    const component = await getComponentUnderCursor(document, position);
    if (token.isCancellationRequested) {
      return null;
    }
    if (component) {
      this.logger.debug(`[CompletionProvider] Found component context: ${component.name}, providing parameter completions`, 'CompletionProvider');
      return this.provideParameterCompletions(component.parameters);
    }

    this.logger.debug(`[CompletionProvider] No completion context found`, 'CompletionProvider');

    // Provide GitLab predefined variable completions
    this.logger.debug(`[CompletionProvider] Providing GitLab predefined variable completions`, 'CompletionProvider');
    return provideGitLabVariableCompletions(linePrefix);
  }

  /**
   * Provide version/tag completions for a component URL after @
   */
  private async provideVersionCompletions(
    document: vscode.TextDocument,
    linePrefix: string,
    position: vscode.Position,
    token: vscode.CancellationToken,
  ): Promise<vscode.CompletionItem[]> {
    this.logger.debug(`[CompletionProvider] Starting version completions for: "${linePrefix}"`, 'CompletionProvider');

    // Extract the component URL before the @
    const urlMatch = parseVersionCompletionPrefix(linePrefix);
    if (!urlMatch) {
      this.logger.warn(`[CompletionProvider] Could not parse component URL from line prefix`, 'CompletionProvider');
      return [];
    }

    const componentUrlBase = urlMatch.base;
    const currentVersionInput = urlMatch.partialVersion;
    // Each item replaces only the text after `@`. Without an explicit range VS Code filters the items against the
    // word at the cursor, and a YAML word pattern that allows `/` and `@` (the Red Hat YAML extension's does) makes
    // that word the whole reference, which no version matches.
    const versionRange = new vscode.Range(position.line, urlMatch.versionStart, position.line, position.character);

    this.logger.debug(`[CompletionProvider] Component URL base: ${componentUrlBase}`, 'CompletionProvider');
    this.logger.debug(`[CompletionProvider] Current version input: "${currentVersionInput}"`, 'CompletionProvider');

    const resolved = await createReferenceResolver(document.uri)(componentUrlBase);
    if (token.isCancellationRequested) {
      return [];
    }
    if (!resolved.resolved) {
      this.logger.debug(`[CompletionProvider] Can't resolve GitLab variables for version completion: ${componentUrlBase}`, 'CompletionProvider');
      return [];
    }

    // The last path segment is the component/template name; the rest is the project path.
    try {
      const url = new URL(resolved.url);
      const gitlabInstance = url.host;
      const pathSegments = url.pathname.split('/').filter(Boolean); // remove empty segments
      if (pathSegments.length < 2) {
        this.logger.warn(`[CompletionProvider] Not enough path segments in URL: ${componentUrlBase}`, 'CompletionProvider');
        return [];
      }
      // Always treat the last two segments as project/template
      const projectPath = pathSegments.slice(0, -1).join('/');
      const componentName = pathSegments[pathSegments.length - 1];
      this.logger.debug(`[CompletionProvider] Parsed (simple) - GitLab: ${gitlabInstance}, Project: ${projectPath}, Template: ${componentName}`, 'CompletionProvider');

      // Get components from cache and find the specific component
      const cacheManager = getComponentCacheManager();
      const components = await cacheManager.getComponents();
      if (token.isCancellationRequested) {
        return [];
      }

      // Find the component by gitlab instance, project path, and component name
      const targetComponent = components.find(comp =>
        comp.gitlabInstance === gitlabInstance &&
        comp.sourcePath === projectPath &&
        comp.name === componentName
      );

      if (!targetComponent) {
        this.logger.warn(`[CompletionProvider] Component not found in cache: ${componentName} from ${gitlabInstance}/${projectPath}`, 'CompletionProvider');
        return [];
      }

      // Get available versions for this component
      let availableVersions = targetComponent.availableVersions || [];
      // If no versions cached, try to fetch them
      if (availableVersions.length === 0) {
        this.logger.info(`[CompletionProvider] No cached versions, fetching...`, 'CompletionProvider');
        try {
          availableVersions = await cacheManager.fetchComponentVersions(targetComponent);
        } catch (error) {
          this.logger.error(`[CompletionProvider] Error fetching versions: ${error}`, 'CompletionProvider');
          availableVersions = ['main', 'master']; // fallback
        }
        if (token.isCancellationRequested) {
          return [];
        }
      }

      this.logger.info(`[CompletionProvider] Found ${availableVersions.length} versions: ${availableVersions.slice(0, 5).join(', ')}`, 'CompletionProvider');

      // The ref a plain insert would pin stays preselected, but never reorders the semver-first list.
      const models = buildVersionItemModels({
        versions: availableVersions,
        partial: currentVersionInput,
        preferred: chooseComponentVersion(availableVersions, targetComponent, readVersionPreferences(), 'main'),
        inFile: versionsInUse(document.getText(), componentUrlBase, position.line),
      });
      const completionItems = models.map(model => this.toVersionItem(model, versionRange));
      this.logger.debug(`[CompletionProvider] Created ${completionItems.length} version completion items`, 'CompletionProvider');
      return completionItems;
    } catch (err) {
      this.logger.error(`[CompletionProvider] Error parsing component URL: ${err}`, 'CompletionProvider');
      return [];
    }
  }

  private toVersionItem(model: VersionItemModel, range: vscode.Range): vscode.CompletionItem {
    const item = new vscode.CompletionItem(
      { label: model.label, description: model.description },
      VERSION_KIND[model.kind],
    );
    // Insert just the ref, since the cursor is already after the `@`.
    item.insertText = model.label;
    item.range = range;
    item.sortText = model.sortText;
    item.preselect = model.preselect;
    return item;
  }

  /**
   * Provide component completions after "component: "
   */
  private async provideComponentCompletions(
    document: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken,
  ): Promise<vscode.CompletionItem[]> {
    this.logger.debug(`[CompletionProvider] Providing component completions`, 'CompletionProvider');

    const cacheManager = getComponentCacheManager();
    const components = await cacheManager.getComponents();
    if (token.isCancellationRequested) {
      return [];
    }

    this.logger.debug(`[CompletionProvider] Found ${components.length} components in cache`, 'CompletionProvider');

    const completionItems: vscode.CompletionItem[] = [];
    const seenComponents = new Set<string>();
    const preferences = readVersionPreferences();
    const serverFqdn = await resolveServerFqdn(document.uri);
    if (token.isCancellationRequested) {
      return [];
    }
    const lines = document.getText().split('\n');
    const textAfterCursor = document.lineAt(position.line).text.slice(position.character);
    // One probe says whether this `component:` line can take an `inputs:` block at all, so each row only has to
    // build its own snippet.
    const canAddInputs = buildComponentInsertSnippet({
      lines, lineIndex: position.line, componentUrl: '', requiredInputs: ['probe'], textAfterCursor,
    }) !== undefined;

    for (const component of components) {
      // Create a unique key for each component to avoid duplicates
      const componentKey = `${component.name}@${component.sourcePath}@${component.gitlabInstance}`;

      if (seenComponents.has(componentKey)) {
        continue;
      }
      seenComponents.add(componentKey);

      const bestVersion = chooseComponentVersion(component.availableVersions ?? [], component, preferences, 'main');

      // Suggest the best version; the user can change it afterwards.
      const componentUrl = buildComponentReference(
        component.gitlabInstance,
        component.sourcePath,
        component.name,
        bestVersion,
        serverFqdn,
      );

      // Version and project on every row, so same-named components from two sources can be told apart.
      const item = new vscode.CompletionItem(
        { label: component.name, detail: ` @${bestVersion}`, description: component.sourcePath },
        vscode.CompletionItemKind.Module,
      );
      this.docsSources.set(item, { description: component.description, parameters: component.parameters ?? [] });

      const requiredInputs = (component.parameters ?? []).filter(param => param.required).map(param => param.name);
      const snippet = canAddInputs
        ? buildComponentInsertSnippet({ lines, lineIndex: position.line, componentUrl, requiredInputs, textAfterCursor })
        : undefined;
      if (snippet) {
        // VS Code re-applies the line's leading whitespace to the snippet's continuation lines.
        item.insertText = new vscode.SnippetString(snippet);
      } else {
        item.insertText = componentUrl;
      }
      completionItems.push(item);
    }

    this.logger.debug(`[CompletionProvider] Created ${completionItems.length} component completion items`, 'CompletionProvider');
    return completionItems;
  }

  private provideParameterCompletions(parameters: ComponentParameter[]): vscode.CompletionItem[] {
    return parameters.map(param => {
      const item = new vscode.CompletionItem(param.name, vscode.CompletionItemKind.Property);
      item.documentation = new vscode.MarkdownString(param.description);

      item.insertText = new vscode.SnippetString(`${param.name}: ${buildInputInsertValue(param)}`);

      return item;
    });
  }

  // Enhanced method to detect if we're in a component inputs section and provide input completions
  private async provideComponentInputCompletions(
    document: vscode.TextDocument,
    position: vscode.Position
  ): Promise<vscode.CompletionItem[] | null> {
    try {
      const text = document.getText();

      const context = findCompletionInputContextAtLine(text, position.line, position.character);
      if (!context) {
        this.logger.debug(`[CompletionProvider] No inputs parameter-name slot at cursor`, 'CompletionProvider');
        return null;
      }

      const { componentUrl, includeKind, existingInputNames } = context;
      const isLocal = includeKind === 'local';

      this.logger.debug(`[CompletionProvider] In inputs ${context.slot} slot for ${componentUrl} (local=${isLocal})`, 'CompletionProvider');

      // Get the component details - local includes resolve from the workspace file, others from cache.
      const component = isLocal
        ? await resolveLocalComponent(componentUrl, document)
        : await this.findComponentInCache(componentUrl, document.uri);
      if (!component || !component.parameters) {
        this.logger.debug(`[CompletionProvider] Component not found in cache or has no parameters: ${componentUrl}`, 'CompletionProvider');
        return null;
      }

      this.logger.debug(`[CompletionProvider] Found component ${component.name} with ${component.parameters.length} parameters; existing inputs: ${existingInputNames.join(', ') || 'none'}`, 'CompletionProvider');

      // A value slot (cursor after a known `inputName:`) offers that input's allowed values, independent of whether
      // it also declares a default — the default is just the pre-filled choice, not a reason to hide the others.
      if (context.slot === 'value') {
        const param = component.parameters.find((p: ComponentParameter) => p.name === context.inputName);
        // A `boolean` input is a closed two-value enum, so offer `true`/`false` even though it declares no `options:`.
        const values = param ? allowedValuesFor(param) : undefined;
        if (!values?.length) {
          this.logger.debug(`[CompletionProvider] Value slot for ${context.inputName} has no options to offer`, 'CompletionProvider');
          return null;
        }
        return values.map((value, index) => {
          const rendered = renderOptionValue(value);
          const item = new vscode.CompletionItem(String(value), vscode.CompletionItemKind.EnumMember);
          item.insertText = rendered;
          // Flag the declared default rather than reordering around it — the list stays in a stable, scannable
          // order (`true` before `false`, or the spec's own `options:` order) whatever the default happens to be.
          const isDefault = param?.default !== undefined && param.default === value;
          item.detail = `${param?.type || 'string'} option${isDefault ? ' (default)' : ''}`;
          // Preserve the declared order of the allowed values in the dropdown.
          item.sortText = String(index).padStart(4, '0');
          return item;
        });
      }

      // Filter out already provided inputs
      const existing = new Set(existingInputNames);
      const missingInputs = component.parameters.filter((param: ComponentParameter) => !existing.has(param.name));

      this.logger.debug(`[CompletionProvider] Found ${missingInputs.length} missing inputs for completion: ${missingInputs.map(p => p.name).join(', ')}`, 'CompletionProvider');

      // Create completion items for missing inputs
      return missingInputs.map((param: ComponentParameter) => {
        const item = new vscode.CompletionItem(param.name, vscode.CompletionItemKind.Property);

        // Enhanced documentation
        let documentation = `**${param.name}** (${param.required ? 'required' : 'optional'})\n\n`;
        documentation += `${param.description || 'No description available'}\n\n`;
        documentation += `**Type:** ${param.type || 'string'}\n`;
        if (param.default !== undefined) {
          documentation += `**Default:** \`${param.default}\`\n`;
        }

        item.documentation = new vscode.MarkdownString(documentation);

        item.insertText = new vscode.SnippetString(`${param.name}: ${buildInputInsertValue(param)}`);

        // Add sorting priority (required params first)
        item.sortText = param.required ? `0${param.name}` : `1${param.name}`;

        // Add detail showing requirement status
        item.detail = `${param.type || 'string'} ${param.required ? '(required)' : '(optional)'}`;

        return item;
      });
    } catch (error) {
      this.logger.error(`[CompletionProvider] Error in provideComponentInputCompletions: ${error}`, 'CompletionProvider');
      return null;
    }
  }

  // Resolves the spec for the exact version the include references, since inputs can differ between versions.
  // `forUri` is the active document's URI — used so variable expansion picks
  // the GitLab host matching the file's containing repo, not workspace[0].
  private async findComponentInCache(componentUrl: string, forUri: vscode.Uri): Promise<Component | null> {
    try {
      const cacheManager = getComponentCacheManager();
      const components = await cacheManager.getComponents();

      const resolved = await createReferenceResolver(forUri)(componentUrl);
      if (!resolved.resolved) {
        this.logger.debug(`[CompletionProvider] Can't resolve GitLab variables in component URL: ${componentUrl}`, 'CompletionProvider');
        return null;
      }

      const identity = parseComponentIdentity(resolved.url);
      if (!identity) {
        this.logger.warn(`[CompletionProvider] Invalid component URL format: ${componentUrl}`, 'CompletionProvider');
        return null;
      }

      this.logger.debug(`[CompletionProvider] Looking for component: ${identity.name}@${identity.version ?? 'unspecified'} in project: ${identity.sourcePath} on ${identity.gitlabInstance}`, 'CompletionProvider');

      const exactVersion = findCachedComponentVersion(components, identity);
      if (exactVersion) {
        this.logger.debug(`[CompletionProvider] Found cached ${exactVersion.name}@${exactVersion.version}`, 'CompletionProvider');
        // Not awaited, so suggestions never wait on GitLab. A moved branch shows up in the next ones.
        void getBranchRefresher().refresh(exactVersion);
        return exactVersion;
      }

      const fetched = await this.fetchReferencedVersion(resolved.url, identity);
      if (fetched) {
        return fetched;
      }

      // Offline or fetch failed: another version's inputs beat offering none.
      const anyVersion = findAnyCachedComponentVersion(components, identity);
      if (anyVersion) {
        this.logger.debug(`[CompletionProvider] Falling back to cached ${anyVersion.name}@${anyVersion.version} for requested ${identity.version ?? 'unspecified'}`, 'CompletionProvider');
        return anyVersion;
      }

      this.logger.debug(`[CompletionProvider] No cached version of ${identity.name} in ${identity.sourcePath}`, 'CompletionProvider');
      return null;
    } catch (error) {
      this.logger.error(`[CompletionProvider] Error finding component in cache: ${error}`, 'CompletionProvider');
      return null;
    }
  }

  // Fetches the referenced version's spec and caches it under that version, as validation does.
  private async fetchReferencedVersion(expandedUrl: string, identity: ComponentIdentity): Promise<Component | null> {
    const version = identity.version;
    if (!version) {
      return null;
    }
    try {
      const fetched = await getComponentService().getComponentFromUrl(expandedUrl);
      if (!fetched || fetched.fetchFailure) {
        return null;
      }
      getComponentCacheManager().addDynamicComponent({
        name: fetched.name,
        description: fetched.description,
        parameters: fetched.parameters,
        source: fetched.source || '',
        sourcePath: identity.sourcePath,
        gitlabInstance: identity.gitlabInstance,
        version,
        url: expandedUrl,
        templatePath: fetched.templatePath,
        cachedAt: Date.now()
      });
      this.logger.debug(`[CompletionProvider] Fetched and cached ${fetched.name}@${version}`, 'CompletionProvider');
      return fetched;
    } catch (error) {
      this.logger.debug(`[CompletionProvider] Error fetching ${identity.name}@${version}: ${error}`, 'CompletionProvider');
      return null;
    }
  }
}

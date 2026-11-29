import * as vscode from 'vscode';
import { Logger } from '../utils/logger';
import { getVariableInfo } from '../utils/gitlabVariables';
import { isGitLabCIFile } from '../utils/gitlabCiFileMatcher';
import { findInputContextAtLine } from './hoverInputContext';
import { buildCommandUri, buildComponentHoverMarkdown, DETACH_HOVER_COMMAND, HOVER_TRUSTED_COMMANDS } from './hoverContentBuilder';
import { findHoverComponent } from './hoverComponentLookup';

export class HoverProvider implements vscode.HoverProvider {
  private logger = Logger.getInstance();

  // Update the hover provider to display component information properly
  public async provideHover(
    document: vscode.TextDocument,
    position: vscode.Position,
    token?: vscode.CancellationToken,
  ): Promise<vscode.Hover | null> {
    // First check if this is a GitLab CI file
    if (!isGitLabCIFile(document)) {
      this.logger.debug(`[HoverProvider] Skipping hover for non-GitLab CI file: ${document.fileName} (language: ${document.languageId})`, 'HoverProvider');
      return null;
    }

    this.logger.debug(`[HoverProvider] Hover requested at line ${position.line + 1}, character ${position.character}`, 'HoverProvider');
    this.logger.debug(`[HoverProvider] File: ${document.fileName} (language: ${document.languageId})`, 'HoverProvider');

    const wordRange = document.getWordRangeAtPosition(position);

    // Check if we're hovering over a component input parameter first
    const inputHover = await this.getComponentInputHover(document, position);
    if (inputHover) {
      return inputHover;
    }

    // Check for GitLab variables
    if (wordRange) {
      const word = document.getText(wordRange);
      this.logger.debug(`[HoverProvider] Checking word at position: "${word}"`, 'HoverProvider');

      // Check if the word is a GitLab variable (with or without $)
      const variableName = word.startsWith('$') ? word.substring(1) : word;

      // Also check if there's a $ before the word
      let fullVariableName = variableName;
      if (wordRange.start.character > 0) {
        const charBefore = document.getText(new vscode.Range(
          new vscode.Position(position.line, wordRange.start.character - 1),
          wordRange.start
        ));
        if (charBefore === '$') {
          fullVariableName = variableName;
        }
      }

      const variableInfo = getVariableInfo(fullVariableName);
      if (variableInfo) {
        this.logger.debug(`[HoverProvider] Found GitLab variable: ${fullVariableName}`, 'HoverProvider');

        const hoverContent = new vscode.MarkdownString();
        hoverContent.appendMarkdown(`## GitLab Variable: \`$${variableInfo.name}\`\n\n`);
        hoverContent.appendMarkdown(`${variableInfo.description}\n\n`);
        hoverContent.appendMarkdown(`**Example value:** \`${variableInfo.example}\`\n\n`);

        if (variableInfo.availableIn) {
          hoverContent.appendMarkdown(`**Available in:** ${variableInfo.availableIn.join(', ')}\n\n`);
        }

        hoverContent.appendMarkdown(`[$(book) GitLab CI Variables Documentation](https://docs.gitlab.com/ee/ci/variables/predefined_variables.html)`);

        hoverContent.supportThemeIcons = true;
        return new vscode.Hover(hoverContent, wordRange);
      }
    }

    const lookup = await findHoverComponent(document, position.line);
    if (token?.isCancellationRequested) return null;

    if (lookup) {
      const { component, latestVersion } = lookup;
      this.logger.debug(`[HoverProvider] Found component: ${component.name} (${component.parameters?.length || 0} parameters)`, 'HoverProvider');

      const hoverContent = new vscode.MarkdownString(
        buildComponentHoverMarkdown(component, {
          documentUri: document.uri.toString(),
          position: { line: position.line, character: position.character },
        }, latestVersion),
      );
      hoverContent.isTrusted = { enabledCommands: [...HOVER_TRUSTED_COMMANDS.enabledCommands] };
      hoverContent.supportThemeIcons = true;

      return new vscode.Hover(hoverContent);
    }

    this.logger.debug(`[HoverProvider] No component found at cursor position`, 'HoverProvider');
    return null;
  }

  /**
   * Check if we're hovering over a component input parameter and provide input-specific hover info
   */
  private async getComponentInputHover(document: vscode.TextDocument, position: vscode.Position): Promise<vscode.Hover | null> {
    try {
      const text = document.getText();
      const lines = text.split('\n');
      const currentLineIndex = position.line;
      const currentLine = lines[currentLineIndex];

      const ctx = findInputContextAtLine(text, currentLineIndex);
      if (!ctx) {
        this.logger.debug(`[HoverProvider] Line ${currentLineIndex + 1} is not a component input`, 'HoverProvider');
        return null;
      }
      const { inputName, componentUrl } = ctx;

      this.logger.debug(`[HoverProvider] Confirmed input "${inputName}" under component ${componentUrl}`, 'HoverProvider');

      // Re-find the include line so we can hand a position to detectIncludeComponent. `findInputContextAtLine`
      // tells us whether to look for `component:` or `local:`.
      const lineKey = `${ctx.includeKind}:`;
      let componentLineIndex = -1;
      for (let i = 0; i < currentLineIndex; i++) {
        if (lines[i].includes(lineKey) && lines[i].includes(componentUrl)) {
          componentLineIndex = i;
          break;
        }
      }
      if (componentLineIndex === -1) return null;

      // Get the component details to find parameter information
      const component = (await findHoverComponent(document, componentLineIndex))?.component;
      if (!component || !component.parameters) {
        this.logger.debug(`[HoverProvider] Could not get component details or no parameters found`, 'HoverProvider');
        return null;
      }

      // Find the matching parameter definition
      const parameterDef = component.parameters.find(param => param.name === inputName);
      if (!parameterDef) {
        this.logger.debug(`[HoverProvider] No parameter definition found for input "${inputName}"`, 'HoverProvider');
        return null;
      }

      this.logger.debug(`[HoverProvider] Found parameter definition for "${inputName}": ${parameterDef.description}`, 'HoverProvider');

      // Create hover content for the input parameter
      const hoverContent = new vscode.MarkdownString();

      // Header with parameter name and component context
      hoverContent.appendMarkdown(`## Input Parameter: \`${parameterDef.name}\`\n\n`);
      hoverContent.appendMarkdown(`*From component: **${component.name}***\n\n`);

      // Description
      if (parameterDef.description) {
        hoverContent.appendMarkdown(`${parameterDef.description}\n\n`);
      }

      // Parameter details
      hoverContent.appendMarkdown(`**Type:** ${parameterDef.type || 'string'}\n\n`);
      hoverContent.appendMarkdown(`**Required:** ${parameterDef.required ? 'Yes' : 'No'}\n\n`);

      if (parameterDef.default !== undefined) {
        hoverContent.appendMarkdown(`**Default Value:** \`${parameterDef.default}\`\n\n`);
      } else {
        hoverContent.appendMarkdown(`**Default Value:** *None*\n\n`);
      }

      const detailsUri = buildCommandUri(DETACH_HOVER_COMMAND, [document.uri.toString(), componentLineIndex]);
      hoverContent.appendMarkdown(`---\n\n[$(open-preview) Details](${detailsUri})`);

      hoverContent.isTrusted = { enabledCommands: [...HOVER_TRUSTED_COMMANDS.enabledCommands] };
      hoverContent.supportThemeIcons = true;

      // Create range for the parameter name only (not the whole line)
      const paramNameStart = currentLine.indexOf(inputName);
      const paramRange = new vscode.Range(
        new vscode.Position(position.line, paramNameStart),
        new vscode.Position(position.line, paramNameStart + inputName.length)
      );

      return new vscode.Hover(hoverContent, paramRange);

    } catch (error) {
      this.logger.error(`[HoverProvider] Error in getComponentInputHover: ${error}`, 'HoverProvider');
      return null;
    }
  }
}

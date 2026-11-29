import * as vscode from 'vscode';
import { HoverProvider } from '../providers/hoverProvider';
import { CompletionProvider } from '../providers/completionProvider';
import type { ComponentCacheManager } from '../services/cache/componentCacheManager';
import type { CachedComponent } from '../types/cache';
import { Logger } from '../utils/logger';
import { getPerformanceMonitor } from '../utils/performanceMonitor';

const logger = Logger.getInstance();

function groupBySource(components: readonly CachedComponent[]): Map<string, CachedComponent[]> {
  return components.reduce((groups, component) => {
    groups.set(component.source, [...(groups.get(component.source) ?? []), component]);
    return groups;
  }, new Map<string, CachedComponent[]>());
}

async function debugCache(cacheManager: ComponentCacheManager): Promise<void> {
  const components = await cacheManager.getComponents();
  const errors = cacheManager.getSourceErrors();

  logger.info('[Extension] === CACHE DEBUG INFO ===', 'Extension');
  logger.info(`[Extension] Total cached components: ${components.length}`, 'Extension');
  logger.info(`[Extension] Total source errors: ${errors.size}`, 'Extension');
  logger.info('[Extension] Components grouped by source:', 'Extension');
  groupBySource(components).forEach((group, source) => {
    logger.info(`[Extension]   ${source}: ${group.length} components`, 'Extension');
    group.forEach(component => {
      logger.debug(`[Extension]     - ${component.name} (${component.gitlabInstance}/${component.sourcePath})`, 'Extension');
    });
  });
  logger.info('[Extension] Source errors:', 'Extension');
  errors.forEach((error, source) => logger.warn(`[Extension]   ${source}: ${error}`, 'Extension'));
  logger.info('[Extension] === END CACHE DEBUG ===', 'Extension');
}

async function testProviders(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showErrorMessage('No active editor');
    return;
  }

  logger.info('[Extension] === PROVIDER TEST ===', 'Extension');
  logger.info(`[Extension] Current file: ${editor.document.fileName}`, 'Extension');
  logger.info(`[Extension] File language: ${editor.document.languageId}`, 'Extension');
  logger.info(`[Extension] Current position: Line ${editor.selection.active.line + 1}, Column ${editor.selection.active.character + 1}`, 'Extension');

  try {
    const hover = await new HoverProvider().provideHover(editor.document, editor.selection.active);
    logger.info(`[Extension] Hover provider result: ${hover ? 'Found hover content' : 'No hover content'}`, 'Extension');
  } catch (error) {
    logger.error(`[Extension] Hover provider error: ${error}`, 'Extension');
  }

  try {
    const completions = await new CompletionProvider().provideCompletionItems(
      editor.document,
      editor.selection.active,
      new vscode.CancellationTokenSource().token,
      { triggerKind: vscode.CompletionTriggerKind.Invoke, triggerCharacter: undefined }
    );
    const count = Array.isArray(completions) ? completions.length : completions?.items.length;
    logger.info(`[Extension] Completion provider result: ${count === undefined ? 'No completions' : `${count} items`}`, 'Extension');
  } catch (error) {
    logger.error(`[Extension] Completion provider error: ${error}`, 'Extension');
  }

  logger.info('[Extension] === END PROVIDER TEST ===', 'Extension');
  vscode.window.showInformationMessage('Provider test completed. Check output panel for results.');
}

function showPerformanceStats(): void {
  const performanceMonitor = getPerformanceMonitor();
  const outputChannel = vscode.window.createOutputChannel('GitLab Component Helper - Performance');
  outputChannel.clear();
  outputChannel.appendLine(performanceMonitor.getSummary());

  const slowestOps = performanceMonitor.getSlowestOperations(10);
  if (slowestOps.length > 0) {
    outputChannel.appendLine('\n=== Top 10 Slowest Operations ===\n');
    slowestOps.forEach((stat, index) => {
      outputChannel.appendLine(`${index + 1}. ${stat.name}`);
      outputChannel.appendLine(`   Average: ${stat.avgDuration.toFixed(2)}ms`);
      outputChannel.appendLine(`   Max: ${stat.maxDuration}ms`);
      outputChannel.appendLine(`   P95: ${stat.p95Duration.toFixed(2)}ms`);
      outputChannel.appendLine(`   Count: ${stat.count}`);
      outputChannel.appendLine('');
    });
  }
  outputChannel.show();

  logger.info('[Extension] Performance statistics displayed', 'Extension');
  vscode.window.showInformationMessage('Performance statistics displayed in output channel');
}

/** Commands for debugging the extension. They are hidden from the command palette. */
export function registerDebugCommands(context: vscode.ExtensionContext, cacheManager: ComponentCacheManager): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('gitlab-component-helper.debugCache', () => debugCache(cacheManager)),
    vscode.commands.registerCommand('gitlab-component-helper.testProviders', testProviders),
    vscode.commands.registerCommand('gitlab-component-helper.showPerformanceStats', showPerformanceStats),
  );
}

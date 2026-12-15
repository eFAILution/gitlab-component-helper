import * as vscode from 'vscode';
import type { ComponentCacheManager } from '../services/cache/componentCacheManager';
import { Logger } from '../utils/logger';

const logger = Logger.getInstance();

async function refreshComponents(cacheManager: ComponentCacheManager): Promise<void> {
  logger.info('[Extension] Manual refresh requested', 'Extension');
  await cacheManager.forceRefresh();
  vscode.window.showInformationMessage('GitLab components refreshed successfully!');
}

async function updateCache(cacheManager: ComponentCacheManager): Promise<void> {
  logger.info('[Extension] Update cache requested', 'Extension');
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'Updating GitLab Component Cache', cancellable: false },
    async (progress) => {
      progress.report({ increment: 0, message: 'Clearing cache and fetching fresh data...' });
      try {
        await cacheManager.updateCache();
        progress.report({ increment: 100, message: 'Cache updated successfully!' });
        vscode.window.showInformationMessage('GitLab component cache updated successfully!');
      } catch (error) {
        logger.error(`[Extension] Cache update failed: ${error}`, 'Extension');
        vscode.window.showErrorMessage(`Failed to update cache: ${error}`);
      }
    }
  );
}

async function resetCache(cacheManager: ComponentCacheManager): Promise<void> {
  logger.info('[Extension] Reset cache requested', 'Extension');
  const confirmation = await vscode.window.showWarningMessage(
    'Are you sure you want to reset the cache? This will clear all cached components and force them to be re-downloaded.',
    { modal: true },
    'Reset Cache'
  );
  if (confirmation !== 'Reset Cache') {
    logger.debug('[Extension] Cache reset cancelled by user', 'Extension');
    return;
  }
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'Resetting GitLab Component Cache', cancellable: false },
    async (progress) => {
      progress.report({ increment: 0, message: 'Clearing all cached data...' });
      try {
        await cacheManager.resetCache();
        progress.report({ increment: 100, message: 'Cache reset successfully!' });
        vscode.window.showInformationMessage('GitLab component cache reset successfully! Cache will be rebuilt on next use.');
      } catch (error) {
        logger.error(`[Extension] Cache reset failed: ${error}`, 'Extension');
        vscode.window.showErrorMessage(`Failed to reset cache: ${error}`);
      }
    }
  );
}

function formatCacheStatus(cacheManager: ComponentCacheManager): string {
  const cacheInfo = cacheManager.getCacheInfo();
  const sourceErrors = cacheManager.getSourceErrors();
  const errorLines = [...sourceErrors].map(([source, error]) => `  - ${source}: ${error}`);
  const health = sourceErrors.size > 0 ? ['', 'Source errors:', ...errorLines] : ['', 'All sources loaded successfully'];
  return [
    'GitLab Component Helper - Cache Status',
    '',
    `Location: ${cacheInfo.location}`,
    `Components: ${cacheInfo.size}`,
    `Last Updated: ${cacheInfo.lastUpdate}`,
    `Persistence: ${cacheInfo.isPersistent ? 'Enabled' : 'Disabled (memory only)'}`,
    ...health,
    '',
    "Cache is stored in VS Code's global state and persists across sessions.",
  ].join('\n');
}

async function showCacheStatus(cacheManager: ComponentCacheManager): Promise<void> {
  await cacheManager.ensureInitialized();
  vscode.window.showInformationMessage(formatCacheStatus(cacheManager), { modal: true });
  logger.info('[Extension] Cache status shown to user', 'Extension');
}

/** The commands that refresh, rebuild or describe the component cache. */
export function registerCacheCommands(context: vscode.ExtensionContext, cacheManager: ComponentCacheManager): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('gitlab-component-helper.refreshComponents', () => refreshComponents(cacheManager)),
    vscode.commands.registerCommand('gitlab-component-helper.updateCache', () => updateCache(cacheManager)),
    vscode.commands.registerCommand('gitlab-component-helper.resetCache', () => resetCache(cacheManager)),
    vscode.commands.registerCommand('gitlab-component-helper.showCacheStatus', () => showCacheStatus(cacheManager)),
  );
}

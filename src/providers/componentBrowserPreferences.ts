import * as vscode from 'vscode';
import type { Logger } from '../utils/logger';
import { LATEST_VERSION_PREFERENCE, versionPreferenceKey } from './versionPreferences';
import { saveVersionPreference } from './versionPreferenceSettings';

/** Does `value` have a string property `field`? */
function hasStringField<K extends string>(value: unknown, field: K): value is Record<K, string> {
  return typeof value === 'object' && value !== null && typeof Reflect.get(value, field) === 'string';
}

/** Which component a preference message is about: its name, project path and instance, or undefined when any is missing. */
function readPreferenceTarget(message: unknown): { name: string; sourcePath: string; gitlabInstance: string } | undefined {
  if (
    !hasStringField(message, 'componentName') ||
    !hasStringField(message, 'sourcePath') ||
    !hasStringField(message, 'gitlabInstance')
  ) {
    return undefined;
  }
  return { name: message.componentName, sourcePath: message.sourcePath, gitlabInstance: message.gitlabInstance };
}

/** Confirm a saved preference, or warn when a workspace setting overrides it. */
function reportPreferenceSaved(confirmation: string, overriddenByWorkspace: boolean): void {
  if (overriddenByWorkspace) {
    vscode.window.showWarningMessage(
      `${confirmation} in user settings, but this workspace sets a different version preference for it, which takes precedence.`,
    );
    return;
  }
  vscode.window.showInformationMessage(confirmation);
}

/**
 * Pin a version as the one completion and the browser offer for a component.
 *
 * @param message The webview's `setDefaultVersion` message.
 * @param logger  Where to log a malformed message or a failed save.
 */
export async function handleSetDefaultVersion(message: unknown, logger: Logger): Promise<void> {
  const target = readPreferenceTarget(message);
  if (!target || !hasStringField(message, 'version')) {
    logger.warn('[ComponentBrowser] Ignoring malformed setDefaultVersion message', 'ComponentBrowser');
    return;
  }
  const { version } = message;
  try {
    const { overriddenByWorkspace } = await saveVersionPreference(versionPreferenceKey(target), version);
    reportPreferenceSaved(`Set default version for ${target.name} to ${version}`, overriddenByWorkspace);
  } catch (error) {
    logger.error(`[ComponentBrowser] Error setting default version: ${error}`, 'ComponentBrowser');
    vscode.window.showErrorMessage(`Error setting default version: ${error}`);
  }
}

/**
 * Make completion and the browser offer the latest stable version of a component.
 *
 * @param message The webview's `setAlwaysUseLatest` message.
 * @param logger  Where to log a malformed message or a failed save.
 */
export async function handleSetAlwaysUseLatest(message: unknown, logger: Logger): Promise<void> {
  const target = readPreferenceTarget(message);
  if (!target) {
    logger.warn('[ComponentBrowser] Ignoring malformed setAlwaysUseLatest message', 'ComponentBrowser');
    return;
  }
  try {
    const { overriddenByWorkspace } = await saveVersionPreference(versionPreferenceKey(target), LATEST_VERSION_PREFERENCE);
    reportPreferenceSaved(`${target.name} will now always use the latest version`, overriddenByWorkspace);
  } catch (error) {
    logger.error(`[ComponentBrowser] Error setting always use latest: ${error}`, 'ComponentBrowser');
    vscode.window.showErrorMessage(`Error setting always use latest: ${error}`);
  }
}

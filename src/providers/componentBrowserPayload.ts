/**
 * Builds what the Component Browser shows from the cache's raw output. `vscode`-free so the unit suite can drive it.
 */

import { classifySourceError, failedSourcesOf } from './componentBrowserErrors';
import { toBrowserSources, type BrowserPayload } from './componentBrowserMessages';
import type { SourceGroup } from './componentBrowserTypes';

/**
 * Decide the browser's state.
 *
 * @param groups          Sources with their projects and components, grouped for display.
 * @param errors          Error message by source name.
 * @param configuredCount How many component sources the user has configured.
 * @returns               `noSources` when nothing is configured and nothing is cached, otherwise the tree with a row
 *                        for each source that failed, marked partial when the source still has components.
 */
export function buildBrowserPayload(
  groups: readonly SourceGroup[],
  errors: Readonly<Record<string, string>>,
  configuredCount: number,
): BrowserPayload {
  if (configuredCount === 0 && groups.length === 0) {
    return { kind: 'noSources' };
  }
  const withComponents = new Set(groups.map(group => group.source));
  return {
    kind: 'ready',
    sources: toBrowserSources(groups),
    failures: failedSourcesOf(errors, withComponents),
  };
}

/**
 * The state for a load that threw, as opposed to one source failing.
 *
 * @param error The thrown value.
 * @returns     The message, with a plain-language summary when it is an auth failure.
 */
export function fatalPayload(error: unknown): BrowserPayload {
  const message = error instanceof Error ? error.message : String(error);
  const { isAuth, summary } = classifySourceError(message);
  return { kind: 'fatal', message, ...(isAuth ? { authSummary: summary } : {}) };
}

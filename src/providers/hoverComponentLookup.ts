/**
 * Resolves the component under a hovered line from cached data only, so `provideHover` never waits on GitLab.
 * A miss starts a background fetch (not awaited) that warms the cache for the next hover, and so does a moved branch.
 */

import * as vscode from 'vscode';
import { createReferenceResolver, detectIncludeComponent, type Component } from './componentDetector';
import { detectLocalIncludeComponent } from './localComponentResolver';
import { matchComponentValue } from '../utils/componentReference';
import { parseComponentIdentity } from '../utils/cachedComponentLookup';
import { getBranchRefresher } from '../services/cache/branchRefresher';
import { getComponentCacheManager } from '../services/cache/componentCacheManager';
import { Logger } from '../utils/logger';
import {
  cachedToHoverComponent,
  latestStableForPin,
  pickHoverCacheEntry,
  placeholderHoverComponent,
} from './hoverCacheLookup';

const logger = Logger.getInstance();

export interface HoverComponentLookup {
  component: Component;
  /** Latest stable semver, only when the versions are already cached. */
  latestVersion?: string;
  /** Every cached ref for the component, when known. */
  availableVersions?: readonly string[];
}

function warmInBackground(task: Promise<unknown>, what: string): void {
  task.catch((error) => logger.debug(`[HoverLookup] Background ${what} failed: ${error}`, 'HoverLookup'));
}

/**
 * Resolve the include on `line` without touching the network.
 *
 * Local includes read the workspace file. Remote components come from the cache; unresolved variables fall back to
 * the detector, which answers without a request on that path.
 *
 * @returns The component and the latest stable version when cached, or `null` when the line isn't an include.
 */
export async function findHoverComponent(
  document: vscode.TextDocument,
  line: number,
): Promise<HoverComponentLookup | null> {
  const position = new vscode.Position(line, 0);
  const local = await detectLocalIncludeComponent(document, position);
  if (local) return { component: local };

  const match = matchComponentValue(document.lineAt(line).text);
  if (!match) return null;

  const resolved = await createReferenceResolver(document.uri)(match.value);
  if (!resolved.resolved) return { component: (await detectIncludeComponent(document, position)) ?? placeholderFor(match.value) };

  const identity = parseComponentIdentity(resolved.url);
  if (!identity) return null;

  const cacheManager = getComponentCacheManager();
  // The stored cache loads lazily; without this the first hover after startup would see an empty cache.
  await cacheManager.ensureLoaded();
  const hit = pickHoverCacheEntry(cacheManager.peekCache().components, identity);
  if (!hit) {
    warmInBackground(detectIncludeComponent(document, position), 'component fetch');
    return { component: placeholderHoverComponent(identity, resolved.url) };
  }

  void getBranchRefresher().refresh(hit.entry);
  if (!hit.availableVersions) {
    warmInBackground(cacheManager.fetchComponentVersions(hit.entry), 'version fetch');
  }
  return {
    component: cachedToHoverComponent(hit.entry, identity, resolved.url),
    latestVersion: latestStableForPin(identity.version, hit.availableVersions),
    availableVersions: hit.availableVersions,
  };
}

function placeholderFor(value: string): Component {
  return { name: value, description: '', parameters: [] };
}

/**
 * Full component for the Details panel. Unlike {@link findHoverComponent} this may fetch, because it runs from a
 * command rather than inside a hover.
 */
export async function loadComponentForDetails(documentUri: string, line: number): Promise<Component | null> {
  const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(documentUri));
  if (line >= document.lineCount) return null;
  return detectIncludeComponent(document, new vscode.Position(line, 0));
}

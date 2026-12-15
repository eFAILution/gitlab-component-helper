/**
 * Pure cache lookups for the hover card. The hover never waits on the network, so everything it shows comes from
 * what the component cache already holds. Free of `vscode` imports for unit tests.
 */

import type { Component } from './componentDetector';
import type { CachedComponent } from '../types/cache';
import {
  findAnyCachedComponentVersion,
  findCachedComponentVersion,
  type ComponentIdentity,
} from '../utils/cachedComponentLookup';
import { getLatestStableSemver, isCleanSemver } from '../utils/semver';

/** What the cache knows about a hovered reference. */
export interface HoverCacheHit {
  /** The entry for the referenced version, or another version of the component when that one isn't cached. */
  entry: CachedComponent;
  /** Known refs for the component's project (tags + branches), when any entry has them. */
  availableVersions: readonly string[] | undefined;
}

/**
 * Find the cache entry to render for a reference, preferring the referenced version.
 *
 * @returns The hit, or `undefined` when the component isn't cached at all.
 */
export function pickHoverCacheEntry(
  components: readonly CachedComponent[],
  identity: ComponentIdentity,
): HoverCacheHit | undefined {
  const entry =
    findCachedComponentVersion(components, identity) ?? findAnyCachedComponentVersion(components, identity);
  if (!entry) return undefined;
  const withVersions = components.find(
    (candidate) =>
      candidate.gitlabInstance === identity.gitlabInstance &&
      candidate.sourcePath === identity.sourcePath &&
      candidate.name === identity.name &&
      (candidate.availableVersions?.length ?? 0) > 0,
  );
  return { entry, availableVersions: withVersions?.availableVersions };
}

/** Convert a cache entry to the shape the hover renders, labelled with the version the file references. */
export function cachedToHoverComponent(entry: CachedComponent, identity: ComponentIdentity, url: string): Component {
  return {
    name: entry.name,
    description: entry.description,
    parameters: entry.parameters,
    version: identity.version ?? entry.version,
    source: `${entry.gitlabInstance}/${entry.sourcePath}`,
    url,
    gitlabInstance: entry.gitlabInstance,
    sourcePath: entry.sourcePath,
    templatePath: entry.templatePath,
    context: { gitlabInstance: entry.gitlabInstance, path: entry.sourcePath },
  };
}

/** Bare card for a component that isn't cached yet: name, version and where it lives. */
export function placeholderHoverComponent(identity: ComponentIdentity, url: string): Component {
  return {
    name: identity.name,
    description: '',
    parameters: [],
    version: identity.version,
    source: `${identity.gitlabInstance}/${identity.sourcePath}`,
    url,
    gitlabInstance: identity.gitlabInstance,
    sourcePath: identity.sourcePath,
    context: { gitlabInstance: identity.gitlabInstance, path: identity.sourcePath },
  };
}

/** Latest stable semver among the known refs, only for a component pinned to a clean semver. */
export function latestStableForPin(
  pinnedVersion: string | undefined,
  availableVersions: readonly string[] | undefined,
): string | undefined {
  if (!pinnedVersion || !isCleanSemver(pinnedVersion) || !availableVersions) return undefined;
  return getLatestStableSemver(availableVersions) ?? undefined;
}

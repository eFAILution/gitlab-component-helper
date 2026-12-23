/**
 * Cache-related type definitions for the GitLab Component Helper extension
 */

import type { ComponentSource } from './api';
import type { ParameterDefault } from './git-component';

/**
 * How a component's ref is classified for caching: a `branch` gets the freshness check (it can move); a `tag` skips it
 * (taken as fixed by convention).
 */
export type RefType = 'branch' | 'tag';

/**
 * Generic cache entry with timestamp for expiration tracking
 */
export interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

/**
 * Cache entry for GitLab catalog data
 */
export interface CatalogCacheEntry {
  components: Array<{
    name: string;
    description?: string;
    variables?: Array<{
      name: string;
      description?: string;
      required?: boolean;
      type?: string;
      default?: ParameterDefault;
    }>;
    latest_version?: string;
  }>;
}

/**
 * Cache entry for individual component data
 */
export interface ComponentCacheEntry {
  name: string;
  description: string;
  parameters: Array<{
    name: string;
    description: string;
    required: boolean;
    type: string;
    default?: ParameterDefault;
    options?: Array<string | number | boolean>;
  }>;
  version?: string;
  source?: string;
  documentationUrl?: string;
  context?: {
    gitlabInstance: string;
    path: string;
  };
}

/**
 * Cache entry for project versions (tags and branches)
 */
export interface ProjectVersionsCacheEntry {
  versions: string[];
  timestamp: number;
}

/**
 * Cached component with all metadata
 */
export interface CachedComponent {
  name: string;
  description: string;
  parameters: Array<{
    name: string;
    description: string;
    required: boolean;
    type: string;
    default?: ParameterDefault;
    options?: Array<string | number | boolean>;
  }>;
  source: string;
  sourcePath: string;
  gitlabInstance: string;
  version: string;
  url: string;
  availableVersions?: string[];
  templatePath?: string;
  /** Catalog `spec.summary` — short one-line component summary. */
  summary?: string;
  /** Catalog `spec.usage` — usage instructions. */
  usage?: string;
  /** Catalog `spec.notes` — additional notes from the component's template header. */
  notes?: string[];
  /** Raw YAML source of the template, populated when the fetch retrieved the template file. */
  rawYaml?: string;
  /** For components pinned to a mutable branch ref, the branch HEAD commit SHA at the time this entry was cached. */
  resolvedSha?: string;
  /** Epoch ms when this branch entry was last fetched/revalidated. */
  cachedAt?: number;
  /** Authoritative ref classification for this entry, resolved once against GitLab and persisted. */
  refType?: RefType;
  /**
   * The per-source tag-version template (e.g. `{name}-{version}`, `apps/{name}/v{version}`) used to scope and strip
   * this component's tags. Its presence marks the source as a tag-per-component monorepo; absent means an ordinary
   * single-component repository whose tags are listed as-is.
   */
  tagPattern?: string;
}

/**
 * What listing a source returned. `incomplete` is set when part of the source could not be read (a rate limit, a
 * timeout), so components may be missing. For a group, the counts say how many projects failed.
 */
export interface SourceListing {
  components: CachedComponent[];
  incomplete?: { error: unknown; failedProjects?: number; totalProjects?: number };
}

/**
 * The subset of {@link CachedComponent} a version lookup actually needs: the project coordinates to query, the
 * current ref to fall back on, and the monorepo template used to scope the returned tags.
 *
 * Version fetching is reachable from surfaces that hold less than a full cache entry — the details panel receives a
 * `ComponentVersion` built in the webview, which carries no `url`. Naming the real requirement lets those callers
 * through instead of failing a `CachedComponent` check on fields the lookup never reads.
 */
export type VersionLookupComponent = Pick<CachedComponent, 'name' | 'sourcePath' | 'gitlabInstance' | 'version'>
  & Pick<CachedComponent, 'tagPattern'>;

/**
 * Serialized form of the per-project version caches, persisted in global state.
 *
 * Holds both maps so they survive a session restart together: the raw tag list and the resolved default branch.
 */
export interface VersionCacheSnapshot {
  tags: Array<[string, string[]]>;
  defaultBranches: Array<[string, string | null]>;
}

/**
 * Persistent cache data structure stored in global state
 */
export interface PersistentCacheData {
  components: CachedComponent[];
  lastRefreshTime: number;
  /** The `componentSources` the last refresh fetched. Absent in caches written before it was tracked. */
  sources?: ComponentSource[];
  /** Serialized version caches. A bare `Array<[key, tags]>` is also accepted on read (no default branches). */
  projectVersionsCache: VersionCacheSnapshot | Array<[string, string[]]>;
  version: string;
  /** Error message by source name from the last refresh. Absent when it had none, and in older caches. */
  sourceErrors?: Record<string, string>;
  /** The last refresh should be retried soon: it had errors and none of them was an auth error. */
  retrySoon?: boolean;
}

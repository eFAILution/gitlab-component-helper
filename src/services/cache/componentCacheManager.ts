import { getComponentService } from '../component';
import type { VersionFetchOptions } from '../component/versionManager';
import { Logger } from '../../utils/logger';
import { getPerformanceMonitor } from '../../utils/performanceMonitor';
import { CachedComponent, PersistentCacheData, VersionLookupComponent } from '../../types/cache';
import { ComponentSource } from '../../types/api';
import { carryOverComponents, dropRemovedSources, reconcileComponentSource, sameSources } from './sourceReconciliation';
import { extractStatusCode, isAuthError } from '../../errors';
import { ProjectCache } from './projectCache';
import { VersionCache } from './versionCache';
import { GroupCache } from './groupCache';
import { sameCachedComponent } from '../../utils/cachedComponentEquality';
import {
  CACHE_KEY_CACHE_TIMESTAMP,
  CACHE_KEY_CACHED_COMPONENTS,
  CACHE_KEY_COMPONENTS,
  CACHE_LOCATION_GLOBAL_STATE,
  CACHE_LOCATION_MEMORY_ONLY,
  DEFAULT_COMPONENT_TYPE_PROJECT,
} from '../../constants/cache';
import { FAILED_SOURCE_RETRY_MS } from '../../constants/timing';
import { CONFIG_DEFAULTS } from '../../core/config/defaults';
import { getRuntime } from '../../core/runtime';
import { Emitter, type Disposable } from '../../core/emitter';
import { createCoalescedWriter } from '../../utils/coalescedWriter';

// Bump when the on-disk CachedComponent shape changes. Mismatched caches are discarded on load so the new fields can be
// populated by re-fetching.
export const CURRENT_CACHE_VERSION = '1.6.0';

/** Cache writes inside this window share one write to storage. */
export const PERSIST_DEBOUNCE_MS = 2000;

export interface ComponentCacheManagerOptions {
  /**
   * Refetch every configured source when the stored cache is empty or expired, once {@link ComponentCacheManager.ensureInitialized}
   * runs. Defaults to `true` (the extension); a host that wants no network traffic until something asks for
   * components passes `false`.
   */
  eagerRefresh?: boolean;
}

/**
 * ComponentCacheManager - Main orchestrator for component caching
 *
 * Responsibilities:
 * - Coordinate between ProjectCache, VersionCache, and GroupCache
 * - Manage component refresh lifecycle
 * - Handle persistence through the runtime storage port (VS Code global state in the extension)
 * - Track source errors
 * - Provide singleton access pattern
 */
export class ComponentCacheManager implements Disposable {
  private logger = Logger.getInstance();
  private performanceMonitor = getPerformanceMonitor();
  private components: CachedComponent[] = [];
  private lastRefreshTime = 0;
  private clearedAt = 0;
  /** The sources the last refresh fetched; undefined until one ran or a stored cache said. */
  private refreshedSources: ComponentSource[] | undefined;
  private refreshInFlight: Promise<void> | undefined;
  private sourceErrors: Map<string, string> = new Map();
  /** The last refresh had errors and none was an auth error, so the list is retried sooner than `cacheTime`. */
  private retrySoon = false;
  private readonly eagerRefresh: boolean;
  private loadPromise: Promise<void> | undefined;
  private initializePromise: Promise<void> | undefined;
  private readonly persistWriter = createCoalescedWriter(async () => {
    await this.ensureLoaded();
    await this.saveCacheToDisk();
  }, PERSIST_DEBOUNCE_MS);

  // Fires whenever the in-memory component list is populated or changes. Consumers that render from the cache (e.g. the
  // document link provider) subscribe so they can re-request once the cache is ready — VS Code caches a provider's
  // result and won't re-ask on its own until the document changes.
  private readonly _onDidChangeComponents = new Emitter<void>();
  public readonly onDidChangeComponents = this._onDidChangeComponents.event;
  private changeNotificationScheduled = false;

  // Specialized cache modules
  private projectCache: ProjectCache;
  private versionCache: VersionCache;
  private groupCache: GroupCache;

  constructor(options: ComponentCacheManagerOptions = {}) {
    this.logger.debug('[ComponentCache] Constructor called', 'ComponentCache');

    // Initialize specialized cache modules
    this.projectCache = new ProjectCache();
    this.versionCache = new VersionCache();
    this.groupCache = new GroupCache(this.projectCache);

    this.eagerRefresh = options.eagerRefresh ?? true;

    // Log cache location info
    const cacheInfo = this.getCacheInfo();
    this.logger.debug(`[ComponentCache] Cache location: ${cacheInfo.location}`, 'ComponentCache');
  }

  /**
   * Load the stored cache and, when it is empty or expired and `eagerRefresh` is on, refetch the sources. The first
   * call starts the work and every later call shares it, so it is cheap to call from every entry point.
   */
  public ensureInitialized(): Promise<void> {
    this.initializePromise ??= this.initializeCache().catch(error => {
      this.logger.debug(`[ComponentCache] Error during initial cache check: ${error}`, 'ComponentCache');
    });
    return this.initializePromise;
  }

  /** Read the stored cache once. Reads that need the stored entries wait on this and never on a network refresh. */
  public ensureLoaded(): Promise<void> {
    this.loadPromise ??= this.loadCacheFromDisk();
    return this.loadPromise;
  }

  /**
   * When `componentSources` no longer matches what the cache was fetched from, wait for the refetch. Otherwise return
   * without waiting on the network, even when the cache has expired.
   */
  public async ensureSourcesCurrent(): Promise<void> {
    await this.ensureLoaded();
    if (!this.sourcesChanged()) return;
    await this.ensureInitialized();
    // The first call can join a refresh that started before the latest edit, so allow one more.
    for (let attempt = 0; attempt < 2 && this.sourcesChanged(); attempt++) {
      await this.refreshComponents();
    }
  }

  private configuredSources(): ComponentSource[] {
    return getRuntime().config.get<ComponentSource[]>('componentSources', []);
  }

  private sourcesChanged(): boolean {
    return !this.refreshedSources || !sameSources(this.refreshedSources, this.configuredSources());
  }

  /** Write any pending cache update to storage now. Call on shutdown. */
  public flush(): Promise<void> {
    return this.persistWriter.flush();
  }

  public dispose(): void {
    void this.flush();
    this._onDidChangeComponents.dispose();
  }

  /** How long the last refresh stays fresh: `cacheTime`, or at most five minutes when it should be retried soon. */
  private freshForMs(): number {
    const cacheTime = getRuntime().config.get<number>('cacheTime', CONFIG_DEFAULTS.cacheTime) * 1000;
    return this.retrySoon ? Math.min(cacheTime, FAILED_SOURCE_RETRY_MS) : cacheTime;
  }

  /**
   * Get cached components, refreshing if expired
   */
  public async getComponents(): Promise<CachedComponent[]> {
    void this.ensureInitialized();
    await this.ensureLoaded();
    const freshFor = this.freshForMs();

    // Check if cache needs refresh
    const expired = Date.now() - this.lastRefreshTime > freshFor || this.sourcesChanged();
    if (expired && !this.refreshInFlight) {
      this.logger.debug(
        '[ComponentCache] Cache expired or sources changed, refreshing components...',
        'ComponentCache'
      );
      this.refreshComponents().catch(error => {
        this.logger.debug(`[ComponentCache] Error during refresh: ${error}`, 'ComponentCache');
      });
    } else if (this.components.length > 0) {
      // Components are cached and fresh, but maybe check if we need to refresh versions
      this.refreshVersions().catch(error => {
        this.logger.debug(
          `[ComponentCache] Error during version refresh: ${error}`,
          'ComponentCache'
        );
      });
    }

    return this.components;
  }

  /** The cache as it is now, without the refresh {@link getComponents} may start, and when it was last reset. */
  public peekCache(): { components: readonly CachedComponent[]; clearedAt: number } {
    return { components: this.components, clearedAt: this.clearedAt };
  }

  /**
   * Add a dynamically fetched component to the cache
   */
  public addDynamicComponent(component: CachedComponent): void {
    try {
      // Dynamic fetches synthesize `source` as `instance/path`; adopt the configured source's display name (and tag
      // template) so the entry merges into its source group instead of spawning a phantom top-level instance node.
      const sources = this.configuredSources();
      component = reconcileComponentSource(component, sources);

      // Check if component already exists (avoid duplicates)
      const existingIndex = this.components.findIndex(
        comp =>
          comp.name === component.name &&
          comp.sourcePath === component.sourcePath &&
          comp.gitlabInstance === component.gitlabInstance &&
          comp.version === component.version
      );

      let changed: boolean;
      if (existingIndex >= 0) {
        // Update existing component. Skip notifying when nothing link-relevant changed — validation re-adds the same
        // entries on every open/change/save, and an unconditional fire would thrash the link provider.
        changed = !sameCachedComponent(this.components[existingIndex], component);
        this.components[existingIndex] = component;
        this.logger.debug(
          `[ComponentCache] Updated existing dynamic component: ${component.name}@${component.version}`,
          'ComponentCache'
        );
      } else {
        // Add new component
        changed = true;
        this.components.push(component);
        this.logger.debug(
          `[ComponentCache] Added new dynamic component: ${component.name}@${component.version} from ${component.gitlabInstance}/${component.sourcePath}`,
          'ComponentCache'
        );
      }

      // Persist so dynamically fetched entries (and their freshness fields) survive across sessions instead of being
      // re-resolved on next launch. Fire-and-forget — a failed save only costs a re-fetch, never correctness.
      this.persistComponentState();

      if (changed) {
        this.notifyComponentsChanged();
      }
    } catch (error) {
      this.logger.debug(
        `[ComponentCache] Error adding dynamic component: ${error}`,
        'ComponentCache'
      );
    }
  }

  /**
   * Persist the current in-memory component list to disk. Use after mutating a cached entry on a read path (e.g. the
   * hover provider recording a branch's `refType`/`cachedAt`/`resolvedSha`) so the update survives the session. Writes
   * are coalesced to one per {@link PERSIST_DEBOUNCE_MS} and flushed on shutdown. A failed save only costs a re-fetch,
   * never correctness.
   */
  public persistComponentState(): void {
    this.persistWriter.schedule();
  }

  // Coalesce a burst of mutations (e.g. a refresh adding many components, or a validation pass re-adding several) into a
  // single emission on the next microtask, so consumers re-request once rather than once per component.
  private notifyComponentsChanged(): void {
    if (this.changeNotificationScheduled) {
      return;
    }
    this.changeNotificationScheduled = true;
    queueMicrotask(() => {
      this.changeNotificationScheduled = false;
      this._onDidChangeComponents.fire();
    });
  }

  public getSourceErrors(): Map<string, string> {
    return new Map(this.sourceErrors); // Return a copy
  }

  public hasErrors(): boolean {
    return this.sourceErrors.size > 0;
  }

  /**
   * Refresh all components from configured sources. A call made while a refresh is running waits for that one.
   */
  public async refreshComponents(): Promise<void> {
    await this.ensureLoaded();
    if (this.refreshInFlight) {
      this.logger.debug('[ComponentCache] Refresh already in progress, waiting for it...', 'ComponentCache');
      return this.refreshInFlight;
    }
    this.refreshInFlight = this.performanceMonitor
      .track('refreshComponents', () => this.refreshComponentsInternal())
      .finally(() => {
        this.refreshInFlight = undefined;
      });
    return this.refreshInFlight;
  }

  private async refreshComponentsInternal(): Promise<void> {
    this.logger.debug('[ComponentCache] Starting component refresh...', 'ComponentCache');

    // Clear project versions cache on full refresh
    this.versionCache.clearCache();

    try{
      const sources = this.configuredSources();

      this.logger.debug(
        `[ComponentCache] Found ${sources.length} configured sources`,
        'ComponentCache'
      );

      const newComponents: CachedComponent[] = [];
      // Built here and assigned with the components, so a save in between never stores a mix of old and new.
      const newErrors = new Map<string, string>();
      const results: Array<{ source: ComponentSource; fetched: CachedComponent[]; keepsPrevious: boolean }> = [];
      let authFailure = false;
      let retryable = false;

      if (sources.length === 0) {
        this.logger.debug(
          '[ComponentCache] No sources configured, leaving the cache empty',
          'ComponentCache'
        );
      } else {
        // Fetch from all configured sources in parallel
        const fetchPromises = sources.map(async source => {
          try {
            // Handle both hostname and full URL formats
            let gitlabInstance = source.gitlabInstance || 'gitlab.com';
            if (gitlabInstance.startsWith('https://')) {
              gitlabInstance = gitlabInstance.replace('https://', '');
            }
            if (gitlabInstance.startsWith('http://')) {
              gitlabInstance = gitlabInstance.replace('http://', '');
            }

            const sourceType = source.type || DEFAULT_COMPONENT_TYPE_PROJECT;
            this.logger.debug(
              `[ComponentCache] Fetching from ${source.name} (${sourceType}: ${gitlabInstance}/${source.path})`,
              'ComponentCache'
            );

            const listing =
              sourceType === 'group'
                ? // Fetch all projects from the group and then get components from each
                  await this.groupCache.fetchComponentsFromGroup(gitlabInstance, source.path, source.name)
                : // Original project-based fetching
                  await this.projectCache.fetchComponentsFromProject(gitlabInstance, source.path, source.name);

            const fetched = listing.components;
            if (listing.incomplete) {
              const reason = listing.incomplete.error instanceof Error ? listing.incomplete.error.message : String(listing.incomplete.error);
              const { failedProjects, totalProjects } = listing.incomplete;
              authFailure ||= isAuthError(listing.incomplete.error);
              retryable = true;
              newErrors.set(
                source.name,
                failedProjects !== undefined && totalProjects !== undefined
                  ? `${failedProjects} of ${totalProjects} projects could not be read: ${reason}`
                  : `Some components could not be read: ${reason}`
              );
            }

            // For a tag-per-component monorepo source, stamp its tag-version template onto each component so version
            // discovery can scope tags to the component. Absent template = ordinary single-component repo.
            if (source.tagPattern) {
              for (const component of fetched) {
                component.tagPattern = source.tagPattern;
              }
            }

            return { source, fetched, keepsPrevious: listing.incomplete !== undefined };
          } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            this.logger.error(
              `[ComponentCache] Error fetching from ${source.name}: ${errorMessage}`,
              'ComponentCache'
            );
            newErrors.set(source.name, errorMessage);
            authFailure ||= isAuthError(error);
            // A source that is gone (404) has nothing worth keeping or retrying.
            const gone = extractStatusCode(error) === 404;
            retryable ||= !gone;
            return { source, fetched: [], keepsPrevious: !gone };
          }
        });

        // **GRACEFUL DEGRADATION** - Use Promise.allSettled to handle partial failures
        const settled = await Promise.allSettled(fetchPromises);

        // Flatten the results, handling both fulfilled and rejected promises
        for (const result of settled) {
          if (result.status === 'fulfilled') {
            results.push(result.value);
            newComponents.push(...result.value.fetched);
          } else if (result.status === 'rejected') {
            this.logger.warn(`[ComponentCache] Source fetch rejected: ${result.reason}`, 'ComponentCache');
          }
        }
      }

      // Read now, not at the start: a dynamic fetch may have added entries while the sources were loading.
      for (const { source, fetched, keepsPrevious } of results) {
        if (keepsPrevious && newErrors.has(source.name)) {
          newComponents.push(...carryOverComponents(this.components, fetched, source, this.refreshedSources));
        }
      }

      this.components = newComponents;
      this.sourceErrors = newErrors;
      // An auth error makes the fetch open a token prompt, so retrying it every few minutes would keep reopening it.
      this.retrySoon = retryable && !authFailure;
      this.lastRefreshTime = Date.now();
      this.refreshedSources = sources;

      // Save cache to disk after successful refresh
      this.persistComponentState();

      this.logger.info(
        `[ComponentCache] Cache updated with ${this.components.length} total components`,
        'ComponentCache'
      );
      this.components.forEach(comp => {
        this.logger.debug(`[ComponentCache]   - ${comp.name} from ${comp.source}`, 'ComponentCache');
      });

      // Fetch available versions for components that don't have them yet
      this.logger.debug(
        `[ComponentCache] Checking which components need version fetching...`,
        'ComponentCache'
      );
      const componentsNeedingVersions = this.components.filter(
        comp => !comp.availableVersions || comp.availableVersions.length === 0
      );

      if (componentsNeedingVersions.length > 0) {
        this.logger.info(
          `[ComponentCache] Fetching versions for ${componentsNeedingVersions.length} components...`,
          'ComponentCache'
        );
        for (const component of componentsNeedingVersions) {
          try {
            await this.fetchComponentVersions(component);
          } catch (error) {
            this.logger.error(
              `[ComponentCache] Error fetching versions for ${component.name}: ${error}`,
              'ComponentCache'
            );
            // Don't fail the whole refresh for version fetch errors
          }
        }
      } else {
        this.logger.info(
          `[ComponentCache] All components already have cached versions`,
          'ComponentCache'
        );
      }

      // Save updated cache to disk
      this.persistComponentState();

      this.notifyComponentsChanged();
    } catch (error) {
      this.logger.error(`[ComponentCache] Error during refresh: ${error}`, 'ComponentCache');
    }
  }

  public async forceRefresh(): Promise<void> {
    this.lastRefreshTime = 0; // Force cache invalidation
    await this.refreshComponents();
  }

  public addComponentToCache(component: CachedComponent): void {
    this.logger.debug(
      `[ComponentCache] Adding component to cache: ${component.name}@${component.version}`,
      'ComponentCache'
    );

    // Check if component already exists (same name, source, and version)
    const existingIndex = this.components.findIndex(
      c =>
        c.name === component.name &&
        c.gitlabInstance === component.gitlabInstance &&
        c.sourcePath === component.sourcePath &&
        c.version === component.version
    );

    if (existingIndex >= 0) {
      // Update existing component
      this.logger.debug(
        `[ComponentCache] Updating existing component: ${component.name}@${component.version}`,
        'ComponentCache'
      );
      this.components[existingIndex] = component;
    } else {
      // Add new component
      this.logger.debug(
        `[ComponentCache] Adding new component: ${component.name}@${component.version}`,
        'ComponentCache'
      );
      this.components.push(component);
    }
  }

  /**
   * Fetch and cache all available versions for a specific component.
   *
   * Takes the narrow {@link VersionLookupComponent} rather than a full cache entry: the lookup is driven entirely by
   * the project coordinates, so callers holding a partial component (the details panel) can use it too.
   */
  public async fetchComponentVersions(component: VersionLookupComponent, options: VersionFetchOptions = {}): Promise<string[]> {
    try {
      await this.ensureLoaded();
      const sortedVersions = await this.versionCache.fetchComponentVersions(component, options);

      // Update the component in cache with available versions
      const cachedComponent = this.components.find(
        c =>
          c.name === component.name &&
          c.sourcePath === component.sourcePath &&
          c.gitlabInstance === component.gitlabInstance
      );

      if (cachedComponent) {
        cachedComponent.availableVersions = sortedVersions;
        // Save cache after updating versions
        this.persistComponentState();
      }

      return sortedVersions;
    } catch (error) {
      this.logger.error(
        `[ComponentCache] Error fetching versions for ${component.name}: ${error}`,
        'ComponentCache'
      );
      if (options.throwOnError) throw error;
      return [component.version]; // Return current version as fallback
    }
  }

  /**
   * Fetch a specific version of a component and add it to cache
   */
  public async fetchSpecificVersion(
    componentName: string,
    sourcePath: string,
    gitlabInstance: string,
    version: string
  ): Promise<CachedComponent | null> {
    await this.ensureLoaded();
    // Check if this version is already cached
    const existingComponent = this.components.find(
      c =>
        c.name === componentName &&
        c.sourcePath === sourcePath &&
        c.gitlabInstance === gitlabInstance &&
        c.version === version
    );

    if (existingComponent) {
      this.logger.info(`[ComponentCache] Version ${version} already cached`, 'ComponentCache');
      return existingComponent;
    }

    // Delegate to ProjectCache
    const cachedComponent = await this.projectCache.fetchSpecificVersion(
      componentName,
      sourcePath,
      gitlabInstance,
      version
    );

    if (cachedComponent) {
      this.components.push(cachedComponent);
    }

    return cachedComponent;
  }

  /**
   * Initialize cache only if needed (smart startup)
   */
  private async initializeCache(): Promise<void> {
    // First, try to load cache from disk. Shared, so it can't put the stored list back over a finished refresh.
    await this.ensureLoaded();

    // If we have components and cache is still valid, don't refresh
    if (!this.sourcesChanged() && this.components.length > 0 && Date.now() - this.lastRefreshTime < this.freshForMs()) {
      const cacheInfo = this.getCacheInfo();
      this.logger.info(
        `[ComponentCache] Cache is still valid (${this.components.length} components, ${Math.round(
          (Date.now() - this.lastRefreshTime) / 1000
        )}s old), skipping refresh`,
        'ComponentCache'
      );
      this.logger.debug(`[ComponentCache] Cache location: ${cacheInfo.location}`, 'ComponentCache');
      this.notifyComponentsChanged();
      return;
    }

    if (!this.eagerRefresh) {
      this.logger.debug('[ComponentCache] Cache is empty, expired or from other sources; eager refresh is off', 'ComponentCache');
      return;
    }

    // If cache is empty, expired or from other sources, do initial refresh
    this.logger.info(
      '[ComponentCache] Cache is empty, expired or from other sources, performing initial refresh...',
      'ComponentCache'
    );
    await this.refreshComponents();
  }

  /**
   * Check if version cache needs refreshing (less frequent than component cache)
   */
  private shouldRefreshVersions(): boolean {
    // Use 4x the component cache time for version refreshes
    const cacheTimeSeconds = getRuntime().config.get<number>('cacheTime', CONFIG_DEFAULTS.cacheTime);
    const versionRefreshInterval = cacheTimeSeconds * 4 * 1000;
    return Date.now() - this.lastRefreshTime > versionRefreshInterval;
  }

  /**
   * Refresh versions for all components (can be called separately from component refresh)
   */
  public async refreshVersions(): Promise<void> {
    if (!this.shouldRefreshVersions()) {
      this.logger.info(
        '[ComponentCache] Version cache is still fresh, skipping version refresh',
        'ComponentCache'
      );
      return;
    }

    this.logger.info(
      '[ComponentCache] Refreshing versions for all components...',
      'ComponentCache'
    );

    for (const component of this.components) {
      try {
        // Clear cached versions to force refresh
        component.availableVersions = undefined;
        await this.fetchComponentVersions(component);
      } catch (error) {
        this.logger.error(
          `[ComponentCache] Error refreshing versions for ${component.name}: ${error}`,
          'ComponentCache'
        );
      }
    }
  }

  /**
   * Load cache from extension global state
   */
  private async loadCacheFromDisk(): Promise<void> {
    if (!this.getCacheInfo().isPersistent) {
      this.logger.warn(
        '[ComponentCache] Cache storage is not persistent; the cache will not survive a restart',
        'ComponentCache'
      );
    }
    // Entries added before the load finished (a dynamic fetch can beat it) must survive it.
    const earlyComponents = this.components;
    try {
      const cacheData = await getRuntime().storage.get<PersistentCacheData>(CACHE_KEY_COMPONENTS);

      if (cacheData && cacheData.version !== CURRENT_CACHE_VERSION) {
        const fromVersion = cacheData.version || 'unversioned';
        this.logger.info(
          `[ComponentCache] Cache schema upgrade (${fromVersion} -> ${CURRENT_CACHE_VERSION}); ` +
            `discarding existing cache so it can be repopulated with the new schema`,
          'ComponentCache'
        );
        this.components = earlyComponents;
        this.lastRefreshTime = 0;
        this.versionCache.clearCache();
        return;
      }

      if (cacheData && cacheData.components && Array.isArray(cacheData.components)) {
        const stored = dropRemovedSources(cacheData.components, cacheData.sources ?? [], this.configuredSources());
        this.components = mergeComponents(stored, earlyComponents);
        this.lastRefreshTime = cacheData.lastRefreshTime || 0;
        this.refreshedSources = cacheData.sources;

        // Errors of sources the user has since removed no longer apply.
        const configuredNames = new Set(this.configuredSources().map(source => source.name));
        this.sourceErrors = new Map(
          Object.entries(cacheData.sourceErrors ?? {}).filter(([name]) => configuredNames.has(name))
        );
        this.retrySoon = cacheData.retrySoon === true && this.sourceErrors.size > 0;

        // Restore version cache
        if (cacheData.projectVersionsCache) {
          this.versionCache.deserializeCache(cacheData.projectVersionsCache);
        }

        this.logger.info(
          `[ComponentCache] Loaded ${this.components.length} components from global state`,
          'ComponentCache'
        );
        this.logger.debug(
          `[ComponentCache] Cache last updated: ${new Date(this.lastRefreshTime).toISOString()}`,
          'ComponentCache'
        );
        this.logger.debug(
          `[ComponentCache] Cache storage: ${this.getCacheInfo().location}`,
          'ComponentCache'
        );
      } else {
        this.logger.info(
          '[ComponentCache] No cached data found in global state, will create new cache',
          'ComponentCache'
        );
        this.logger.debug(
          `[ComponentCache] Cache storage: ${this.getCacheInfo().location}`,
          'ComponentCache'
        );
      }
    } catch (error) {
      this.logger.error(
        `[ComponentCache] Error loading cache from global state: ${error}`,
        'ComponentCache'
      );
      // Reset to the early entries (usually none) on error
      this.components = earlyComponents;
      this.lastRefreshTime = 0;
      this.versionCache.clearCache();
    }
  }

  /**
   * Save cache to extension global state
   */
  private async saveCacheToDisk(): Promise<void> {
    try {
      const cacheData: PersistentCacheData = {
        components: this.components,
        lastRefreshTime: this.lastRefreshTime,
        ...(this.refreshedSources && { sources: this.refreshedSources }),
        projectVersionsCache: this.versionCache.serializeCache(),
        version: CURRENT_CACHE_VERSION,
        ...(this.sourceErrors.size > 0 && { sourceErrors: Object.fromEntries(this.sourceErrors) }),
        ...(this.retrySoon && { retrySoon: true }),
      };

      await getRuntime().storage.update(CACHE_KEY_COMPONENTS, cacheData);

      this.logger.info(
        `[ComponentCache] Saved cache to global state (${this.components.length} components)`,
        'ComponentCache'
      );
      this.logger.debug(
        `[ComponentCache] Cache storage: ${this.getCacheInfo().location}`,
        'ComponentCache'
      );
    } catch (error) {
      this.logger.error(
        `[ComponentCache] Error saving cache to global state: ${error}`,
        'ComponentCache'
      );
    }
  }

  /**
   * Get cache location information for debugging
   */
  public getCacheInfo(): {
    location: string;
    size: number;
    lastUpdate: string;
    isPersistent: boolean;
  } {
    const lastUpdateDate =
      this.lastRefreshTime > 0 ? new Date(this.lastRefreshTime).toISOString() : 'Never';

    const isPersistent = getRuntime().storage.persistent === true;

    return {
      location: isPersistent ? CACHE_LOCATION_GLOBAL_STATE : CACHE_LOCATION_MEMORY_ONLY,
      size: this.components.length,
      lastUpdate: lastUpdateDate,
      isPersistent,
    };
  }

  /**
   * Update cache - Forces refresh of all cached data
   */
  public async updateCache(): Promise<void> {
    this.logger.info('[ComponentCache] Updating cache - forcing refresh of all data');

    // Force refresh of components from all sources
    await this.forceRefresh();

    // Also trigger update on the ComponentService singleton
    const componentService = getComponentService();
    componentService.updateCache();

    this.logger.info('[ComponentCache] Cache update completed successfully');
  }

  /**
   * Reset cache - Completely clears all cached data
   */
  public async resetCache(): Promise<void> {
    this.logger.info('[ComponentCache] Resetting cache - clearing all cached data');

    await this.ensureLoaded();
    // A pending write would put the old list back after the reset.
    this.persistWriter.cancel();

    // Clear in-memory caches
    this.components = [];
    this.versionCache.clearCache();
    this.sourceErrors.clear();
    this.retrySoon = false;
    this.lastRefreshTime = 0;
    this.clearedAt = Date.now();
    this.notifyComponentsChanged();

    // Clear persistent storage
    try {
      const { storage } = getRuntime();
      await storage.update(CACHE_KEY_COMPONENTS, undefined);
      await storage.update(CACHE_KEY_CACHED_COMPONENTS, undefined);
      await storage.update(CACHE_KEY_CACHE_TIMESTAMP, undefined);
      this.logger.debug('[ComponentCache] Cleared persistent cache storage', 'ComponentCache');
    } catch (error) {
      this.logger.warn(
        `[ComponentCache] Failed to clear persistent storage: ${error}`,
        'ComponentCache'
      );
    }

    // Also trigger reset on the ComponentService singleton
    const componentService = getComponentService();
    componentService.resetCache();

    this.logger.info('[ComponentCache] Cache reset completed successfully');
  }

  /**
   * Get detailed cache statistics
   */
  public getCacheStats(): {
    componentsCount: number;
    projectVersionsCacheCount: number;
    sourceErrorsCount: number;
    lastRefreshTime: number;
    memoryUsage: {
      components: string[];
      projectVersions: string[];
      sourceErrors: string[];
    };
    componentService: {
      catalogCacheSize: number;
      componentCacheSize: number;
      sourceCacheSize: number;
    };
  } {
    const componentService = getComponentService();
    const serviceStats = componentService.getCacheStats();
    const versionCacheStats = this.versionCache.getCacheStats();

    return {
      componentsCount: this.components.length,
      projectVersionsCacheCount: versionCacheStats.count,
      sourceErrorsCount: this.sourceErrors.size,
      lastRefreshTime: this.lastRefreshTime,
      memoryUsage: {
        components: this.components.map(c => `${c.name} (${c.source})`),
        projectVersions: versionCacheStats.keys,
        sourceErrors: Array.from(this.sourceErrors.keys()),
      },
      componentService: {
        catalogCacheSize: serviceStats.catalogCacheSize,
        componentCacheSize: serviceStats.componentCacheSize,
        sourceCacheSize: serviceStats.sourceCacheSize,
      },
    };
  }

}

const sameComponentKey = (a: CachedComponent, b: CachedComponent): boolean =>
  a.name === b.name && a.sourcePath === b.sourcePath && a.gitlabInstance === b.gitlabInstance && a.version === b.version;

/** The stored list with the in-memory entries laid over it: a match is replaced, anything new is added. */
function mergeComponents(stored: CachedComponent[], inMemory: CachedComponent[]): CachedComponent[] {
  const fresh = inMemory.filter(component => !stored.some(other => sameComponentKey(other, component)));
  const replaced = stored.map(component => inMemory.find(other => sameComponentKey(other, component)) ?? component);
  return [...replaced, ...fresh];
}

// Singleton instance
let cacheManager: ComponentCacheManager | null = null;

/**
 * @param options Applied only when this call creates the singleton.
 */
export function getComponentCacheManager(options?: ComponentCacheManagerOptions): ComponentCacheManager {
  if (!cacheManager) {
    cacheManager = new ComponentCacheManager(options);
  }
  return cacheManager;
}

/** Write any pending cache update now. Call from `deactivate()`. Does nothing when no manager was ever created. */
export function flushComponentCache(): Promise<void> {
  return cacheManager?.flush() ?? Promise.resolve();
}

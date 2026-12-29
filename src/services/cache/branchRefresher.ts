/**
 * Keeps cached components that follow a branch current. A branch can move after its component was cached, so every
 * lookup that serves such an entry asks here whether the branch HEAD is still the commit the entry was read from.
 *
 * Free of `vscode` imports for unit tests.
 */

import { DEFAULT_BRANCH_CACHE_TIME_SECONDS } from '../../constants/timing';
import { Emitter } from '../../core/emitter';
import type { CachedComponent } from '../../types/cache';
import { findCachedComponentVersion } from '../../utils/cachedComponentLookup';
import { Logger } from '../../utils/logger';
import { getComponentService, type ComponentService } from '../component';
import { getComponentCacheManager, type ComponentCacheManager } from './componentCacheManager';

const RECHECK_AFTER_MS = DEFAULT_BRANCH_CACHE_TIME_SECONDS * 1000;
const COMMIT_SHA = /^[0-9a-f]{40}$/;

type Cache = Pick<ComponentCacheManager, 'addDynamicComponent' | 'peekCache' | 'persistComponentState'>;
type Service = Pick<ComponentService, 'isRefATag' | 'resolveBranchSha' | 'getComponentFromUrl'>;

const keyOf = (entry: CachedComponent): string =>
  JSON.stringify([entry.gitlabInstance, entry.sourcePath, entry.name, entry.version]);

export class BranchRefresher {
  private readonly logger = Logger.getInstance();
  private readonly inFlight = new Map<string, Promise<CachedComponent>>();
  /** When each entry was last looked up on GitLab, answered or not, so being offline doesn't mean a try per keystroke. */
  private readonly lastTried = new Map<string, number>();
  private readonly inputsChanged = new Emitter<void>();
  /** Fires after a moved branch brought different inputs into the cache. */
  readonly onDidChangeInputs = this.inputsChanged.event;

  constructor(
    private readonly cache: Cache,
    private readonly service: Service,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /**
   * Refetch the entry when its branch has moved. Asks GitLab at most once a minute per entry, and callers that ask
   * at the same time share one check.
   *
   * @param entry The cached entry about to be served.
   * @returns The current entry: a refetched one when the branch moved, otherwise `entry` itself. Never rejects; when
   *          GitLab can't answer, the cached entry stands.
   */
  refresh(entry: CachedComponent): Promise<CachedComponent> {
    const key = keyOf(entry);
    const running = this.inFlight.get(key);
    if (running) return running;
    if (!this.isDue(entry, key)) return Promise.resolve(entry);

    this.lastTried.set(key, this.now());
    const check = this.check(entry)
      .catch((error) => {
        this.logger.debug(`[BranchRefresher] Keeping cached ${entry.name}@${entry.version}: ${error}`, 'BranchRefresher');
        return entry;
      })
      .finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, check);
    return check;
  }

  private isDue(entry: CachedComponent, key: string): boolean {
    if (entry.refType === 'tag' || COMMIT_SHA.test(entry.version)) return false;
    const last = Math.max(entry.cachedAt ?? 0, this.lastTried.get(key) ?? 0);
    return this.now() - last >= RECHECK_AFTER_MS;
  }

  private async check(entry: CachedComponent): Promise<CachedComponent> {
    const { gitlabInstance, sourcePath, name, version } = entry;
    if (!entry.refType) {
      const isTag = await this.service.isRefATag(gitlabInstance, sourcePath, version);
      if (isTag === null) return entry;
      entry.refType = isTag ? 'tag' : 'branch';
      this.cache.persistComponentState();
      if (isTag) return entry;
    }

    // Read before the component: if the branch moves in between, the next check sees a newer HEAD and refetches.
    const head = await this.service.resolveBranchSha(gitlabInstance, sourcePath, version);
    if (!head) return entry;
    if (head === entry.resolvedSha) {
      entry.cachedAt = this.now();
      this.cache.persistComponentState();
      return entry;
    }

    // An entry with no recorded commit could be from any point of the branch, so it's refetched once too.
    const fetched = await this.service.getComponentFromUrl(`https://${gitlabInstance}/${sourcePath}/${name}@${version}`);
    if (!fetched || fetched.fetchFailure) return entry;
    // A full refresh may have replaced the entry meanwhile, or dropped it when its source was removed.
    const cached = findCachedComponentVersion(this.cache.peekCache().components, entry);
    const current: CachedComponent = {
      ...(cached ?? entry),
      refType: entry.refType,
      description: fetched.description,
      parameters: fetched.parameters,
      templatePath: fetched.templatePath,
      resolvedSha: head,
      cachedAt: this.now(),
    };
    if (cached) this.cache.addDynamicComponent(current);
    if (JSON.stringify(entry.parameters) !== JSON.stringify(current.parameters)) this.inputsChanged.fire();
    return current;
  }
}

let shared: BranchRefresher | undefined;

/** The refresher every provider shares, over the shared cache and service. */
export function getBranchRefresher(): BranchRefresher {
  shared ??= new BranchRefresher(getComponentCacheManager(), getComponentService());
  return shared;
}

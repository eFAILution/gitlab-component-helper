/**
 * The catalog snapshot: when the configured sources are listed, where the result is kept, and who waits for a
 * listing. Only allowed hosts are ever passed to discovery. A listing where a source failed is kept in memory for
 * a few minutes and never stored, so a failure heals without waiting out `cacheTime`.
 */

import { FAILED_SOURCE_RETRY_MS } from '../constants/timing';
import { CONFIG_DEFAULTS } from '../core/config/defaults';
import type { StoragePort } from '../core/ports';
import { getRuntime } from '../core/runtime';
import { Logger } from '../utils/logger';
import {
  componentKey,
  createGitLabDiscovery,
  listCatalog,
  MAX_CATALOG_ENTRIES,
  readSources,
  sourceFor,
  type CatalogDiscovery,
  type CatalogEntry,
  type ComponentCoordinates,
  type ListedSource,
  type SourceFailure,
} from './catalogDiscovery';
import { ToolError } from './server';

const logger = Logger.getInstance();

export const CATALOG_STORAGE_KEY = 'mcp-catalog';
export const CATALOG_WAIT_MS = 45000;
export { FAILED_SOURCE_RETRY_MS };
export const MIN_REFRESH_INTERVAL_MS = 60 * 1000;
const STORAGE_SCHEMA = 1;

export interface CatalogSnapshot {
  entries: readonly CatalogEntry[];
  /** Epoch ms. */
  fetchedAt: number;
  failures: readonly SourceFailure[];
  /** Hosts of configured sources the server may not contact. */
  blockedHosts: readonly string[];
  /** Sources listed (the allowed ones). */
  sources: number;
  truncated: boolean;
}

export interface CatalogService {
  /** The catalog, listing the sources first when there is no fresh snapshot. */
  load(options?: { refresh?: boolean }): Promise<CatalogSnapshot>;
  /** The entry for a component from a fresh snapshot in memory or storage. Never contacts GitLab. */
  find(identity: ComponentCoordinates): Promise<CatalogEntry | undefined>;
  /** The tagPattern of the configured source a component belongs to. */
  tagPatternFor(identity: ComponentCoordinates): string | undefined;
}

export interface CatalogOptions {
  isHostAllowed(host: string): boolean;
  discovery?: CatalogDiscovery;
  storage?: StoragePort;
  sources?: () => unknown;
  cacheTimeMs?: () => number;
  batchSize?: () => number;
  now?: () => number;
  waitMs?: number;
}

interface Listing {
  fingerprint: string;
  fetchedAt: number;
  entries: readonly CatalogEntry[];
  failures: readonly SourceFailure[];
  truncated: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function toEntry(value: unknown): CatalogEntry | undefined {
  if (!isRecord(value)) return undefined;
  const { name, sourcePath, gitlabInstance } = value;
  if (typeof name !== 'string' || typeof sourcePath !== 'string' || typeof gitlabInstance !== 'string') return undefined;
  const text = (field: unknown): string => (typeof field === 'string' ? field : '');
  const inputNames = Array.isArray(value.inputNames) ? value.inputNames.filter((item): item is string => typeof item === 'string') : [];
  return {
    name,
    description: text(value.description),
    inputNames,
    source: text(value.source),
    sourcePath,
    gitlabInstance,
    ...(typeof value.latestStable === 'string' ? { latestStable: value.latestStable } : {}),
    ...(typeof value.tagPattern === 'string' ? { tagPattern: value.tagPattern } : {}),
  };
}

/** A stored listing, or `undefined` when the value isn't shaped like one. */
function toListing(value: unknown): Listing | undefined {
  if (!isRecord(value) || value.schema !== STORAGE_SCHEMA) return undefined;
  if (typeof value.fingerprint !== 'string' || typeof value.fetchedAt !== 'number' || !Array.isArray(value.entries)) return undefined;
  const entries = value.entries.slice(0, MAX_CATALOG_ENTRIES).flatMap((item) => toEntry(item) ?? []);
  return { fingerprint: value.fingerprint, fetchedAt: value.fetchedAt, entries, failures: [], truncated: value.truncated === true };
}

const fingerprintOf = (sources: readonly ListedSource[]): string =>
  JSON.stringify(sources.map((source) => [source.host, source.type, source.path, source.tagPattern ?? '', source.name]).sort());

export function createCatalogService(options: CatalogOptions): CatalogService {
  const now = options.now ?? Date.now;
  const waitMs = options.waitMs ?? CATALOG_WAIT_MS;
  const storage = (): StoragePort => options.storage ?? getRuntime().storage;
  const rawSources = options.sources ?? ((): unknown => getRuntime().config.get('componentSources', CONFIG_DEFAULTS.componentSources));
  const cacheTimeMs = options.cacheTimeMs ?? ((): number => getRuntime().config.get('cacheTime', CONFIG_DEFAULTS.cacheTime) * 1000);
  const batchSize = options.batchSize ?? ((): number => getRuntime().config.get('batchSize', CONFIG_DEFAULTS.batchSize));
  let discovery = options.discovery;
  const getDiscovery = (): CatalogDiscovery => (discovery ??= createGitLabDiscovery());

  let current: Listing | undefined;
  let inFlight: Promise<Listing> | undefined;
  let lastAttemptAt = Number.NEGATIVE_INFINITY;
  let storedRead: Promise<void> | undefined;

  const readStored = (): Promise<void> =>
    (storedRead ??= storage()
      .get<unknown>(CATALOG_STORAGE_KEY)
      .then((value) => {
        current ??= toListing(value);
      })
      .catch(() => undefined));

  const view = () => {
    const all = readSources(rawSources());
    const allowed = all.filter((source) => options.isHostAllowed(source.host));
    const blockedHosts = [...new Set(all.filter((source) => !options.isHostAllowed(source.host)).map((source) => source.host))];
    return { allowed, blockedHosts, fingerprint: fingerprintOf(allowed) };
  };

  const isFresh = (listing: Listing | undefined, fingerprint: string): listing is Listing => {
    if (!listing || listing.fingerprint !== fingerprint) return false;
    const limit = listing.failures.length > 0 ? Math.min(cacheTimeMs(), FAILED_SOURCE_RETRY_MS) : cacheTimeMs();
    return now() - listing.fetchedAt < limit;
  };

  const store = async (listing: Listing): Promise<void> => {
    try {
      const { fingerprint, fetchedAt, entries, truncated } = listing;
      await storage().update(CATALOG_STORAGE_KEY, { schema: STORAGE_SCHEMA, fingerprint, fetchedAt, entries, truncated });
    } catch (error) {
      logger.debug(`[MCP] Could not store the component catalog: ${error instanceof Error ? error.name : 'error'}`, 'MCP');
    }
  };

  /** The new entries plus, for each failed source, what the previous listing of the same sources held for it. */
  const withPreviousEntries = (
    entries: readonly CatalogEntry[],
    failures: readonly SourceFailure[],
    allowed: readonly ListedSource[],
    previous: Listing | undefined,
    fingerprint: string
  ): readonly CatalogEntry[] => {
    if (failures.length === 0 || previous?.fingerprint !== fingerprint) return entries;
    const failed = allowed.filter((source) => failures.some((failure) => failure.source === source.name && failure.host === source.host));
    const carried = previous.entries.filter((entry) => sourceFor(failed, entry) !== undefined);
    const byKey = new Map([...carried, ...entries].map((entry) => [componentKey(entry), entry]));
    return [...byKey].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, entry]) => entry).slice(0, MAX_CATALOG_ENTRIES);
  };

  const list = async (allowed: readonly ListedSource[], fingerprint: string): Promise<Listing> => {
    try {
      lastAttemptAt = now();
      const previous = current;
      const listed = await listCatalog(allowed, getDiscovery(), batchSize());
      const { failures, truncated } = listed;
      const entries = withPreviousEntries(listed.entries, failures, allowed, previous, fingerprint);
      const listing: Listing = { fingerprint, fetchedAt: now(), entries, failures, truncated };
      current = listing;
      if (failures.length === 0) await store(listing);
      return listing;
    } finally {
      inFlight = undefined;
    }
  };

  const waitFor = async (listing: Promise<Listing>, sources: number): Promise<Listing> => {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(
          new ToolError(
            `The component catalog is still being listed from GitLab (${sources} source(s)). ` +
              'It keeps loading in the background: call search_components again in a few seconds.'
          )
        );
      }, waitMs);
    });
    try {
      return await Promise.race([listing, timeout]);
    } finally {
      clearTimeout(timer);
    }
  };

  const snapshotOf = (listing: Listing, sources: number, blockedHosts: readonly string[]): CatalogSnapshot => ({
    entries: listing.entries,
    fetchedAt: listing.fetchedAt,
    failures: listing.failures,
    blockedHosts,
    sources,
    truncated: listing.truncated,
  });

  return {
    load: async ({ refresh = false } = {}) => {
      const { allowed, blockedHosts, fingerprint } = view();
      if (allowed.length === 0) {
        return { entries: [], fetchedAt: now(), failures: [], blockedHosts, sources: 0, truncated: false };
      }
      await readStored();
      if (isFresh(current, fingerprint) && (!refresh || now() - lastAttemptAt < MIN_REFRESH_INTERVAL_MS)) {
        return snapshotOf(current, allowed.length, blockedHosts);
      }
      if (!inFlight) {
        inFlight = list(allowed, fingerprint);
        // A caller that gave up waiting must not turn a later failure into an unhandled rejection.
        inFlight.catch(() => undefined);
      }
      return snapshotOf(await waitFor(inFlight, allowed.length), allowed.length, blockedHosts);
    },
    find: async (identity) => {
      const { fingerprint } = view();
      await readStored();
      if (!isFresh(current, fingerprint)) return undefined;
      const key = componentKey(identity);
      return current.entries.find((entry) => componentKey(entry) === key);
    },
    tagPatternFor: (identity) => sourceFor(readSources(rawSources()), identity)?.tagPattern,
  };
}

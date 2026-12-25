/**
 * Lists the configured component sources and turns what they hold into catalog entries. No storage and no clock: the
 * snapshot in `catalog.ts` decides when to list. Source errors are reduced to a kind and a status code here, so no
 * text from a GitLab response ever reaches a tool result.
 */

import { classifyFetchFailure, extractStatusCode, isAuthError, type FetchFailureKind } from '../errors';
import { latestStableVersion } from '../providers/versionPreferences';
import { getComponentService } from '../services/component/componentService';
import { GroupCache } from '../services/cache/groupCache';
import { ProjectCache } from '../services/cache/projectCache';
import { VersionCache } from '../services/cache/versionCache';
import type { CachedComponent, SourceListing, VersionLookupComponent } from '../types/cache';
import { DEFAULT_GITLAB_HOST, normalizeHost } from './adapters/network';
import { MAX_TEXT_LENGTH } from './tools/sanitize';

export const MAX_CATALOG_ENTRIES = 5000;
const MAX_INPUT_NAMES = 200;

/** A configured source, checked and normalized. */
export interface ListedSource {
  name: string;
  host: string;
  path: string;
  type: 'project' | 'group';
  tagPattern?: string;
}

export interface CatalogEntry {
  name: string;
  /** Raw, capped at the text limit; cleaned again at output. */
  description: string;
  inputNames: string[];
  /** Display name (a group source's components read `<source>/<project>`). */
  source: string;
  sourcePath: string;
  gitlabInstance: string;
  /** The full tag for a `tagPattern` source. */
  latestStable?: string;
  tagPattern?: string;
}

export type SourceFailureKind = FetchFailureKind | 'auth';

export interface SourceFailure {
  source: string;
  host: string;
  kind: SourceFailureKind;
  statusCode?: number;
  code?: string;
  /** Set when only part of the source could not be read: its other components are still listed. */
  partial?: true;
  failedProjects?: number;
  totalProjects?: number;
}

export interface ComponentCoordinates {
  gitlabInstance: string;
  sourcePath: string;
  name: string;
}

export interface CatalogDiscovery {
  /** Drop in-memory listings so the next call reads GitLab again. */
  reset(): void;
  listSource(source: ListedSource): Promise<SourceListing>;
  versions(component: VersionLookupComponent): Promise<string[]>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const nonEmptyString = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

function toSource(value: unknown): ListedSource | undefined {
  if (!isRecord(value) || !nonEmptyString(value.path)) return undefined;
  return {
    name: nonEmptyString(value.name) ? value.name : value.path,
    host: normalizeHost(nonEmptyString(value.gitlabInstance) ? value.gitlabInstance : DEFAULT_GITLAB_HOST),
    path: value.path,
    type: value.type === 'group' ? 'group' : 'project',
    ...(nonEmptyString(value.tagPattern) ? { tagPattern: value.tagPattern } : {}),
  };
}

/** The `componentSources` setting, which can come from repository files: keep only well-formed entries. */
export function readSources(raw: unknown): ListedSource[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((value) => toSource(value) ?? []);
}

const withoutPort = (host: string): string => host.replace(/:\d+$/, '');

/** Identifies one component across catalog entries, tool arguments, and include URLs, whatever port each was written with. */
export function componentKey({ gitlabInstance, sourcePath, name }: ComponentCoordinates): string {
  return `${withoutPort(gitlabInstance)}/${sourcePath}/${name}`.toLowerCase();
}

/** The source a component belongs to: a project source on its path, else a group source above it. */
export function sourceFor(sources: readonly ListedSource[], identity: ComponentCoordinates): ListedSource | undefined {
  const host = withoutPort(identity.gitlabInstance).toLowerCase();
  const path = identity.sourcePath.toLowerCase();
  const onHost = sources.filter((source) => withoutPort(source.host).toLowerCase() === host);
  return (
    onHost.find((source) => source.type === 'project' && source.path.toLowerCase() === path) ??
    onHost.find((source) => source.type === 'group' && path.startsWith(`${source.path.toLowerCase()}/`))
  );
}

export function createGitLabDiscovery(): CatalogDiscovery {
  const projects = new ProjectCache();
  const groups = new GroupCache(projects);
  let versions = new VersionCache();
  return {
    reset: () => {
      getComponentService().updateCache();
      versions = new VersionCache();
    },
    listSource: (source) =>
      source.type === 'group'
        ? groups.fetchComponentsFromGroup(source.host, source.path, source.name)
        : projects.fetchComponentsFromProject(source.host, source.path, source.name),
    versions: (component) => versions.fetchComponentVersions(component),
  };
}

function toFailure(error: unknown, source: ListedSource): SourceFailure {
  const statusCode = extractStatusCode(error);
  const reason = isAuthError(error) ? { kind: 'auth' as const, ...(statusCode ? { statusCode } : {}) } : classifyFetchFailure(error);
  return { source: source.name, host: source.host, ...reason };
}

interface SourceResult {
  components: CachedComponent[];
  failure?: SourceFailure;
}

async function listOne(source: ListedSource, discovery: CatalogDiscovery): Promise<SourceResult> {
  try {
    const listed = await discovery.listSource(source);
    const components = listed.components.map((component) => (source.tagPattern ? { ...component, tagPattern: source.tagPattern } : component));
    if (!listed.incomplete) return { components };
    const { error, failedProjects, totalProjects } = listed.incomplete;
    const counts = failedProjects !== undefined && totalProjects !== undefined ? { failedProjects, totalProjects } : {};
    return { components, failure: { ...toFailure(error, source), partial: true, ...counts } };
  } catch (error) {
    return { components: [], failure: toFailure(error, source) };
  }
}

function dedupeSorted(components: readonly CachedComponent[]): CachedComponent[] {
  const byKey = new Map<string, CachedComponent>();
  components.forEach((component) => {
    const key = componentKey(component);
    if (!byKey.has(key)) byKey.set(key, component);
  });
  return [...byKey].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, component]) => component);
}

async function warmVersions(components: readonly CachedComponent[], discovery: CatalogDiscovery, batchSize: number): Promise<void> {
  const byProject = new Map<string, CachedComponent>();
  components.forEach((component) => {
    const key = `${component.gitlabInstance}|${component.sourcePath}`;
    if (!byProject.has(key)) byProject.set(key, component);
  });
  const firsts = [...byProject.values()];
  const size = Math.max(1, batchSize);
  for (let start = 0; start < firsts.length; start += size) {
    await Promise.all(firsts.slice(start, start + size).map((component) => discovery.versions(component).catch(() => [])));
  }
}

async function toEntry(component: CachedComponent, discovery: CatalogDiscovery): Promise<CatalogEntry> {
  const versions = await discovery.versions(component).catch(() => []);
  const latestStable = latestStableVersion(versions, { name: component.name, tagPattern: component.tagPattern });
  return {
    name: component.name,
    description: component.description.slice(0, MAX_TEXT_LENGTH),
    inputNames: component.parameters.map((parameter) => parameter.name).slice(0, MAX_INPUT_NAMES),
    source: component.source,
    sourcePath: component.sourcePath,
    gitlabInstance: component.gitlabInstance,
    ...(latestStable ? { latestStable } : {}),
    ...(component.tagPattern ? { tagPattern: component.tagPattern } : {}),
  };
}

export async function listCatalog(
  sources: readonly ListedSource[],
  discovery: CatalogDiscovery,
  batchSize: number
): Promise<{ entries: CatalogEntry[]; failures: SourceFailure[]; truncated: boolean }> {
  discovery.reset();
  const results = await Promise.all(sources.map((source) => listOne(source, discovery)));
  const failures = results.flatMap((result) => (result.failure ? [result.failure] : []));
  const unique = dedupeSorted(results.flatMap((result) => result.components));
  const kept = unique.slice(0, MAX_CATALOG_ENTRIES);
  await warmVersions(kept, discovery, batchSize);
  const entries = await Promise.all(kept.map((component) => toEntry(component, discovery)));
  return { entries, failures, truncated: unique.length > MAX_CATALOG_ENTRIES };
}

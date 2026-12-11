import type { FixableItem } from '../core/validation/fixPlan';

/**
 * Remembers which `document.version` each published diagnostics set was computed for. Fix-all builds edits from
 * diagnostic ranges, which point at the wrong text once the document has moved on, so it only runs on a fresh set.
 */
export interface DiagnosticsVersionTracker {
  record(documentUri: string, version: number): void;
  forget(documentUri: string): void;
  /** True only when diagnostics were published for exactly this document version. */
  isFresh(documentUri: string, version: number): boolean;
}

export function createDiagnosticsVersionTracker(): DiagnosticsVersionTracker {
  const versions = new Map<string, number>();
  return {
    record: (documentUri, version) => void versions.set(documentUri, version),
    forget: (documentUri) => void versions.delete(documentUri),
    isFresh: (documentUri, version) => versions.get(documentUri) === version,
  };
}

/** Shared by the validation provider (records) and the fix-all code (checks). */
export const publishedDiagnosticsVersions = createDiagnosticsVersionTracker();

/** Tracker key for the separate "newer version available" diagnostics set, which is published on its own schedule. */
export function versionSetKey(documentUri: string): string {
  return `${documentUri}#versions`;
}

/**
 * Keep only the items whose diagnostics set was computed for `version`. The input/structure set and the version set
 * are checked separately, so a stale version set never blocks fixes from a fresh input set.
 */
export function selectFreshItems(
  items: readonly FixableItem[],
  tracker: DiagnosticsVersionTracker,
  documentUri: string,
  version: number,
): FixableItem[] {
  const inputsFresh = tracker.isFresh(documentUri, version);
  const versionsFresh = tracker.isFresh(versionSetKey(documentUri), version);
  return items.filter((item) =>
    item.metadata?.code === 'outdated-component-version' ? versionsFresh : inputsFresh,
  );
}

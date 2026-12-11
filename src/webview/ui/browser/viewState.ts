/**
 * What the Component Browser remembers across a reload or a hidden tab: the search text, which groups are open, the
 * selected row and the scroll position. The webview keeps it with `setState`, so the host never swaps the document to
 * refresh data and the user keeps their place.
 *
 * Pure and `vscode`-free so the unit suite drives it directly.
 */

import type { BrowserSource } from '../../../providers/componentBrowserMessages';
import { projectKey, sourceKey } from './treeRows';

export interface ViewState {
  query: string;
  /** Open groups, or null before the user has opened or closed any (the host's defaults apply). */
  expanded: string[] | null;
  /** The open groups from before the search began, restored when it is cleared. */
  expandedBeforeSearch: string[] | null;
  selectedKey: string | null;
  focusedKey: string | null;
  scrollTop: number;
}

export const EMPTY_VIEW_STATE: ViewState = {
  query: '',
  expanded: null,
  expandedBeforeSearch: null,
  selectedKey: null,
  focusedKey: null,
  scrollTop: 0,
};

const stringOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function stringList(value: unknown): string[] | null {
  return Array.isArray(value) && value.every(item => typeof item === 'string') ? value : null;
}

/**
 * Read a state blob back from `getState`, tolerating a missing, stale or hand-edited one.
 *
 * @param raw Whatever `getState` returned.
 * @returns   A complete state; any field that is absent or the wrong type takes its empty value.
 */
export function readViewState(raw: unknown): ViewState {
  if (typeof raw !== 'object' || raw === null) {
    return EMPTY_VIEW_STATE;
  }
  const record = raw as Record<string, unknown>;
  const scrollTop = record.scrollTop;
  return {
    query: typeof record.query === 'string' ? record.query : '',
    expanded: stringList(record.expanded),
    expandedBeforeSearch: stringList(record.expandedBeforeSearch),
    selectedKey: stringOrNull(record.selectedKey),
    focusedKey: stringOrNull(record.focusedKey),
    scrollTop: typeof scrollTop === 'number' && Number.isFinite(scrollTop) && scrollTop > 0 ? scrollTop : 0,
  };
}

/**
 * The groups to show open after data arrives.
 *
 * @param saved   The restored state.
 * @param sources The tree just received.
 * @returns       The user's choices when they made any, otherwise the groups the host marked expanded.
 */
export function initialExpanded(saved: ViewState, sources: readonly BrowserSource[]): Set<string> {
  if (saved.expanded) {
    return new Set(saved.expanded);
  }
  const open = new Set<string>();
  for (const source of sources) {
    if (source.isExpanded) {
      open.add(sourceKey(source));
    }
    for (const project of source.projects) {
      if (project.isExpanded) {
        open.add(projectKey(source, project));
      }
    }
  }
  return open;
}

/** Open groups plus the pre-search snapshot, which change together. */
export interface Expansion {
  expanded: ReadonlySet<string>;
  beforeSearch: ReadonlySet<string> | null;
}

/**
 * Update the open groups when the search text changes.
 *
 * Starting a search snapshots the open groups and opens every group holding a match, so results are visible; clearing
 * it restores the snapshot. A search that narrows or widens keeps the snapshot and only adds the groups it needs.
 *
 * @param current   The open groups and snapshot now.
 * @param searching Whether the new query is non-blank.
 * @param groups    Keys of the groups holding a match for the new query.
 * @returns         The open groups and snapshot to use.
 */
export function expansionForSearch(
  current: Expansion,
  searching: boolean,
  groups: ReadonlySet<string>,
): Expansion {
  if (!searching) {
    return current.beforeSearch ? { expanded: current.beforeSearch, beforeSearch: null } : current;
  }
  return {
    expanded: new Set([...current.expanded, ...groups]),
    beforeSearch: current.beforeSearch ?? current.expanded,
  };
}

/**
 * The open groups to start from once the first data arrives: what the user left open before a reload, or the host's
 * defaults on a first visit.
 *
 * @param restored The state read back from `getState`.
 * @param sources  The tree just received.
 * @returns        The open groups, with the pre-search snapshot when a search was in progress.
 */
export function restoreExpansion(restored: ViewState, sources: readonly BrowserSource[]): Expansion {
  return {
    expanded: initialExpanded(restored, sources),
    beforeSearch: restored.expandedBeforeSearch ? new Set(restored.expandedBeforeSearch) : null,
  };
}

/**
 * Flip one group open or closed.
 *
 * @param expansion The open groups now.
 * @param key       The group's row key.
 * @param expand    Whether to open it; omitted flips it.
 * @returns         The new open groups.
 */
export function toggleGroup(expansion: Expansion, key: string, expand?: boolean): Expansion {
  const open = expand ?? !expansion.expanded.has(key);
  const next = new Set(expansion.expanded);
  if (open) {
    next.add(key);
  } else {
    next.delete(key);
  }
  return { ...expansion, expanded: next };
}

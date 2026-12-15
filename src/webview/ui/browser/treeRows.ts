/**
 * The Component Browser's tree as a flat list of visible rows, and keyboard navigation over it.
 *
 * Pure and `vscode`-free so the unit suite drives it directly.
 */

import type {
  BrowserComponent, BrowserProject, BrowserSource, FailedSource,
} from '../../../providers/componentBrowserMessages';

/** Separator inside row keys; a control character, so no source, project or component name can contain it by accident. */
const SEP = '\u0001';

export type RowKind = 'source' | 'project' | 'component' | 'failure';

/** One row of the tree as it is currently displayed. */
export interface TreeRow {
  key: string;
  kind: RowKind;
  level: number;
  parentKey: string | null;
  expandable: boolean;
  expanded: boolean;
}

export const sourceKey = (source: BrowserSource): string => `s${SEP}${source.source}`;

export const projectKey = (source: BrowserSource, project: BrowserProject): string =>
  `p${SEP}${source.source}${SEP}${project.gitlabInstance}${SEP}${project.path}`;

export const componentKey = (source: BrowserSource, project: BrowserProject, component: BrowserComponent): string =>
  `c${SEP}${source.source}${SEP}${project.gitlabInstance}${SEP}${project.path}${SEP}${component.name}`;

export const failureKey = (failed: FailedSource): string => `f${SEP}${failed.source}`;

/** What decides which rows exist. */
export interface RowFilter {
  expanded: ReadonlySet<string>;
  /** Present while searching: only these components and the groups holding them are shown. */
  search?: { components: ReadonlySet<string>; groups: ReadonlySet<string> };
}

/**
 * Flatten the tree to the rows on screen, in order. A collapsed group contributes its own row and none below it.
 *
 * @param failures Sources that failed to load; listed first.
 * @param sources  The tree as the host sent it.
 * @param filter   Which groups are open and, while searching, which rows survive.
 * @returns        The visible rows.
 */
export function visibleRows(
  failures: readonly FailedSource[],
  sources: readonly BrowserSource[],
  filter: RowFilter,
): TreeRow[] {
  const rows: TreeRow[] = failures.map(failed => ({
    key: failureKey(failed), kind: 'failure', level: 0, parentKey: null, expandable: false, expanded: false,
  }));
  const { expanded, search } = filter;
  const keep = (key: string): boolean => !search || search.components.has(key);

  for (const source of sources) {
    const sKey = sourceKey(source);
    if (search && !search.groups.has(sKey)) {
      continue;
    }
    const sourceOpen = expanded.has(sKey);
    rows.push({ key: sKey, kind: 'source', level: 0, parentKey: null, expandable: true, expanded: sourceOpen });
    if (!sourceOpen) {
      continue;
    }
    for (const project of source.projects ?? []) {
      const pKey = projectKey(source, project);
      if (search && !search.groups.has(pKey)) {
        continue;
      }
      const projectOpen = expanded.has(pKey);
      rows.push({ key: pKey, kind: 'project', level: 1, parentKey: sKey, expandable: true, expanded: projectOpen });
      if (!projectOpen) {
        continue;
      }
      for (const component of project.components ?? []) {
        const cKey = componentKey(source, project, component);
        if (keep(cKey)) {
          rows.push({ key: cKey, kind: 'component', level: 2, parentKey: pKey, expandable: false, expanded: false });
        }
      }
    }
  }
  return rows;
}

export type NavKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End';

/** What a navigation key does: move focus, and perhaps open or close a group. */
export interface NavResult {
  focusKey: string;
  toggle?: { key: string; expand: boolean };
}

/**
 * Resolve an arrow, Home or End key against the visible rows, following the ARIA tree pattern.
 *
 * Right opens a closed group, then steps into an open one; Left closes an open group, then steps out to the parent.
 *
 * @param rows       The visible rows.
 * @param currentKey The focused row, or null when none is.
 * @param key        The key pressed.
 * @returns          The effect, or null when the key does nothing here.
 */
export function navigate(rows: readonly TreeRow[], currentKey: string | null, key: NavKey): NavResult | null {
  if (rows.length === 0) {
    return null;
  }
  const index = rows.findIndex(row => row.key === currentKey);
  const current = rows[index];
  switch (key) {
    case 'Home':
      return { focusKey: rows[0].key };
    case 'End':
      return { focusKey: rows[rows.length - 1].key };
    case 'ArrowDown':
      return { focusKey: rows[Math.min(index + 1, rows.length - 1)].key };
    case 'ArrowUp':
      return { focusKey: rows[Math.max(index - 1, 0)].key };
    case 'ArrowRight':
      return current ? expandOrDescend(rows, index) : null;
    case 'ArrowLeft':
      return current ? collapseOrAscend(rows, index) : null;
  }
}

function expandOrDescend(rows: readonly TreeRow[], index: number): NavResult | null {
  const current = rows[index];
  if (!current.expandable) {
    return null;
  }
  if (!current.expanded) {
    return { focusKey: current.key, toggle: { key: current.key, expand: true } };
  }
  const child = rows[index + 1];
  return child?.parentKey === current.key ? { focusKey: child.key } : null;
}

function collapseOrAscend(rows: readonly TreeRow[], index: number): NavResult | null {
  const current = rows[index];
  if (current.expandable && current.expanded) {
    return { focusKey: current.key, toggle: { key: current.key, expand: false } };
  }
  return current.parentKey ? { focusKey: current.parentKey } : null;
}

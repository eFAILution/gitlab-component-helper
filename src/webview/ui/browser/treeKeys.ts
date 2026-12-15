/**
 * What a key press means on a tree row. Pure, so the key map is tested without a DOM.
 */

import { navigate, type NavKey, type TreeRow } from './treeRows';

/** The effect of a key, for the app to carry out. Fields are present only for the ones that apply. */
export interface KeyEffect {
  focusKey?: string;
  toggle?: { key: string; expand: boolean | undefined };
  /** Enter or Space on a group or a failed source: act on the row itself. */
  activate?: boolean;
  /** Enter on a component. */
  insert?: boolean;
  /** Space on a component. */
  details?: boolean;
  /** V on a component. */
  versionMenu?: boolean;
}

const NAV_KEYS: ReadonlySet<string> = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

/**
 * Map a key on a focused row to its effect.
 *
 * Up, Down, Left, Right, Home and End follow the ARIA tree pattern. Enter inserts a component and Space opens its
 * details; on a group they both toggle it. V opens the version picker of a component.
 *
 * @param key         `KeyboardEvent.key`.
 * @param rows        The visible rows.
 * @param currentKey  The focused row.
 * @param isComponent Whether that row is a component.
 * @returns           The effect, or null when the key does nothing here.
 */
export function handleTreeKey(
  key: string,
  rows: readonly TreeRow[],
  currentKey: string,
  isComponent: boolean,
): KeyEffect | null {
  if (NAV_KEYS.has(key)) {
    const result = navigate(rows, currentKey, key as NavKey);
    return result && { focusKey: result.focusKey, ...(result.toggle ? { toggle: result.toggle } : {}) };
  }
  if (key === 'Enter') {
    return isComponent ? { insert: true } : { activate: true };
  }
  if (key === ' ') {
    return isComponent ? { details: true } : { activate: true };
  }
  if ((key === 'v' || key === 'V') && isComponent) {
    return { versionMenu: true };
  }
  return null;
}

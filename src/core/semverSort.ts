/**
 * Ordering for a component's refs in a version picker: clean semver tags newest first, then every other ref
 * (branches and floating refs such as `main` or `~latest`) in their original order.
 *
 * Kept free of `vscode` imports so the unit suite can exercise it directly.
 */

import { compareSemver, isCleanSemver } from '../utils/semver';

export interface OrderedRefs {
  /** Clean stable semver refs, newest first. */
  readonly semver: readonly string[];
  /** Everything else, in the order given. */
  readonly other: readonly string[];
}

/**
 * Split refs into semver (newest first) and the rest.
 *
 * @param refs Candidate refs, any order. Duplicates are dropped.
 */
export function orderRefsNewestFirst(refs: readonly string[]): OrderedRefs {
  const unique = [...new Set(refs)];
  const semver = unique
    .filter(isCleanSemver)
    .sort((left, right) => compareSemver(right, left) ?? 0);
  const other = unique.filter((ref) => !isCleanSemver(ref));
  return { semver, other };
}

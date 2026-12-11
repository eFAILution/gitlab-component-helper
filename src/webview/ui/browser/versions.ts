/**
 * Version bookkeeping for the Component Browser rows.
 *
 * Pure and `vscode`-free so the unit suite drives it directly.
 */

import type { BrowserComponent } from '../../../providers/componentBrowserMessages';
import { stripTagPrefix } from '../../../services/component/tagScoping';

/** Where a component's version list stands. */
export type VersionStatus = 'idle' | 'loading' | 'loaded' | 'error';

/** What the host has told the browser about one component's versions since the tree arrived. */
export interface VersionInfo {
  status: VersionStatus;
  versions: readonly string[];
  defaultVersion: string;
}

/** Identifies a component across the sources that list it. */
export const versionKey = (component: { gitlabInstance: string; sourcePath: string; name: string }): string =>
  `${component.gitlabInstance}\u0001${component.sourcePath}\u0001${component.name}`;

/**
 * The versions to offer: the fetched list once it has arrived, otherwise the one that came with the tree.
 *
 * @param component The component.
 * @param info      Fetch state for it, when any.
 * @returns         Full tags, in the host's order.
 */
export function versionsOf(component: BrowserComponent, info: VersionInfo | undefined): readonly string[] {
  return info?.status === 'loaded' ? info.versions : component.availableVersions;
}

/**
 * The version a row acts on: the user's pick, else the default, else the first known.
 *
 * @param component The component.
 * @param info      Fetch state for it, when any.
 * @param chosen    The version the user picked in this session.
 * @returns         A full tag, or `''` while none is known.
 */
export function effectiveVersion(
  component: BrowserComponent,
  info: VersionInfo | undefined,
  chosen: string | undefined,
): string {
  const versions = versionsOf(component, info);
  if (chosen && versions.includes(chosen)) {
    return chosen;
  }
  const preferred = info?.status === 'loaded' ? info.defaultVersion : component.defaultVersion;
  return preferred || versions[0] || '';
}

/** A version's display text: monorepo tags lose their component prefix, everything else shows as is. */
export function versionLabel(component: BrowserComponent, version: string): string {
  return component.tagPattern ? stripTagPrefix(version, component.name, component.tagPattern) : version;
}

/**
 * The components whose versions must be fetched: those the tree arrived without any for.
 *
 * @param components A project's components.
 * @returns          Those still needing a fetch.
 */
export function needingVersions(components: readonly BrowserComponent[]): BrowserComponent[] {
  return components.filter(component => component.availableVersions.length === 0);
}

/**
 * Pure model of the version picker shown after `component: …@`: which refs to offer, in what order, and how each
 * row is described. The provider turns these into `vscode.CompletionItem`s. Free of `vscode` imports for unit tests.
 */

import { orderRefsNewestFirst } from '../core/semverSort';
import { getLatestStableSemver } from '../utils/semver';
import { matchComponentValue } from '../utils/componentReference';
import { splitComponentRef } from './componentVersionCheck';

export type VersionRefKind = 'tag' | 'branch';

export interface VersionItemModel {
  label: string;
  /** Short note shown beside the label, or `undefined` when there is nothing useful to add. */
  description: string | undefined;
  kind: VersionRefKind;
  /** Orders semver newest first, then everything else. */
  sortText: string;
  /** True for the ref a plain insert of the component would pin. */
  preselect: boolean;
}

export interface VersionModelInput {
  /** Every known ref for the component. */
  versions: readonly string[];
  /** What has been typed after `@`; refs not containing it (case-insensitive) are dropped. */
  partial: string;
  /** The ref a plain insert would use. */
  preferred: string;
  /** Refs the document already pins for this component elsewhere. */
  inFile: ReadonlySet<string>;
}

const FLOATING_LATEST = '~latest';
const SORT_WIDTH = 5;

function describeRef(ref: string, kind: VersionRefKind, latestStable: string | null, inFile: ReadonlySet<string>): string | undefined {
  const notes: string[] = [];
  if (ref === latestStable) notes.push('latest stable');
  if (inFile.has(ref)) notes.push('in this file');
  if (ref === FLOATING_LATEST) notes.push('always newest');
  else if (kind === 'branch') notes.push('branch');
  return notes.length > 0 ? notes.join(' · ') : undefined;
}

/**
 * Build the rows for the version picker: semver newest first, then branches and floating refs. There is no cap;
 * typing narrows the list.
 */
export function buildVersionItemModels(input: VersionModelInput): VersionItemModel[] {
  const { semver, other } = orderRefsNewestFirst(input.versions);
  const latestStable = getLatestStableSemver(semver);
  const needle = input.partial.toLowerCase();
  const rows: Array<{ ref: string; kind: VersionRefKind }> = [
    ...semver.map((ref) => ({ ref, kind: 'tag' as const })),
    ...other.map((ref) => ({ ref, kind: 'branch' as const })),
  ];
  return rows
    .filter(({ ref }) => ref.toLowerCase().includes(needle))
    .map(({ ref, kind }, index) => ({
      label: ref,
      description: describeRef(ref, kind, latestStable, input.inFile),
      kind,
      sortText: String(index).padStart(SORT_WIDTH, '0'),
      preselect: ref === input.preferred,
    }));
}

/**
 * Refs the document already pins for a component, read from the other `component:` lines that share its base.
 *
 * @param text        Full document text.
 * @param baseUrl     The component reference before the `@`, as written.
 * @param excludeLine The 0-based line being completed; its own half-typed ref is not "in this file".
 */
export function versionsInUse(text: string, baseUrl: string, excludeLine: number): Set<string> {
  const found = new Set<string>();
  text.split('\n').forEach((lineText, index) => {
    if (index === excludeLine) return;
    const match = matchComponentValue(lineText);
    if (!match) return;
    const { baseUrl: base, version } = splitComponentRef(match.value);
    if (base === baseUrl && version) found.add(version);
  });
  return found;
}

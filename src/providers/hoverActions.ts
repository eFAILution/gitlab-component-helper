/**
 * Pure helpers behind the hover card's command links: decoding the `[documentUri, line, ...]` arguments the links
 * carry, and working out the exact edit that bumps a pinned version. Free of `vscode` imports for unit tests.
 */

import { findOutdatedComponentRefs } from './componentVersionCheck';

/** The hovered `component:` line, as encoded in a hover command link. */
export interface HoverTarget {
  documentUri: string;
  line: number;
}

/** Replace `[startCol, endCol)` on `line` with `newText`. */
export interface VersionRefEdit {
  line: number;
  startCol: number;
  endCol: number;
  newText: string;
}

/**
 * Validate the first two command arguments.
 *
 * @returns The target, or `null` for anything that isn't `[string, non-negative integer, ...]`.
 */
export function parseHoverTarget(documentUri: unknown, line: unknown): HoverTarget | null {
  if (typeof documentUri !== 'string' || documentUri.length === 0) return null;
  if (typeof line !== 'number' || !Number.isInteger(line) || line < 0) return null;
  return { documentUri, line };
}

/**
 * The edit that moves the pinned ref on a `component:` line to `newVersion`.
 *
 * Reuses the outdated-version detection, so it agrees with the quick fix about which refs are editable: only a
 * clean semver pin moving to a strictly newer clean semver.
 *
 * @param lineText   The text of the `component:` line.
 * @param line       Its 0-based line number in the document.
 * @param newVersion The version to move to.
 * @returns The edit, or `null` when the line has no updatable pin.
 */
export function buildVersionBumpEdit(
  lineText: string,
  line: number,
  newVersion: string,
): VersionRefEdit | null {
  const [finding] = findOutdatedComponentRefs(lineText, () => [newVersion]);
  if (!finding) return null;
  return { line, startCol: finding.refStart, endCol: finding.refEnd, newText: newVersion };
}

/** Whether `documentUri` (a URI string) is one of the documents currently open in the editor. */
export function isOpenDocumentUri(documentUri: string, openDocumentUris: readonly string[]): boolean {
  return openDocumentUris.includes(documentUri);
}

/** Whether `newVersion` is a ref the cache already knows for the component. Without cached versions nothing is. */
export function isKnownVersion(newVersion: string, cachedVersions: readonly string[] | undefined): boolean {
  return Boolean(cachedVersions?.includes(newVersion));
}

/** Whether `line` is a real line of a document with `lineCount` lines. */
export function isLineInRange(line: number, lineCount: number): boolean {
  return line >= 0 && line < lineCount;
}

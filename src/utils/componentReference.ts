/**
 * GitLab's `include: component:` value is `<fqdn>/<project-path>/<component>@<version>` — no scheme. The parsers
 * downstream (all `new URL(...)`) take the `https://` URL {@link referenceToUrl} builds from it.
 */

/** Matches `component: <base>@<partial-version>` at the end of a line prefix, tolerating an opening quote. */
const VERSION_PREFIX_REGEX = /component:\s*['"]?([^\s'"@]+)@([^\s'"]*)$/;

/** Matches a `component:` line (optionally a `- ` list item), capturing the value without its quotes. */
const COMPONENT_VALUE_REGEX = /^(\s*(?:-\s*)?component:\s*['"]?)([^\s'"#]+)/;

/**
 * Extract the value of a `component:` line, unquoted.
 *
 * @returns The value and the column it starts at, or `null` when the line isn't a `component:` entry.
 */
export function matchComponentValue(line: string): { value: string; start: number } | null {
  const match = COMPONENT_VALUE_REGEX.exec(line);
  return match ? { value: match[2], start: match[1].length } : null;
}

/**
 * Build the value GitLab accepts for `include: component:`.
 *
 * @param serverFqdn The GitLab host of the repository the reference is written into, when known. A component on that
 *                   same host is written as `$CI_SERVER_FQDN/…` — GitLab's recommended form, which keeps the include
 *                   working if the project is mirrored or moved to another instance.
 * @returns `<instance>/<sourcePath>/<name>`, suffixed with `@<version>` when a version is given.
 */
export function buildComponentReference(
  instance: string,
  sourcePath: string,
  name: string,
  version?: string,
  serverFqdn?: string,
): string {
  const host = serverFqdn && serverFqdn.toLowerCase() === instance.toLowerCase() ? '$CI_SERVER_FQDN' : instance;
  const base = `${host}/${sourcePath}/${name}`;
  return version ? `${base}@${version}` : base;
}

/** An `http://` or `https://` written at the start of a `component:` value, which GitLab rejects. */
export const COMPONENT_SCHEME_REGEX = /^https?:\/\//i;

/**
 * Turn a written `host/path` component reference (no variables) into an `https://` URL `new URL()` can parse. A
 * scheme already written in the value is dropped first, so `https://host/...` doesn't become `https://https://host/...`.
 */
export function referenceToUrl(reference: string): string {
  return `https://${reference.replace(COMPONENT_SCHEME_REGEX, '')}`;
}

/**
 * Detect a version being typed after `@` in a `component:` value.
 *
 * @returns The reference before `@` exactly as written — GitLab variables included, for the caller to expand — the
 *          partial version after it, and the column that partial version starts at (right after the `@`), or `null`
 *          when the line isn't a component version slot.
 */
export function parseVersionCompletionPrefix(
  linePrefix: string,
): { base: string; partialVersion: string; versionStart: number } | null {
  const match = VERSION_PREFIX_REGEX.exec(linePrefix);
  return match ? { base: match[1], partialVersion: match[2], versionStart: linePrefix.length - match[2].length } : null;
}

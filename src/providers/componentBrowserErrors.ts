/**
 * Plain-language reading of a source's load error. `vscode`-free so the unit suite can drive it directly.
 */

import type { FailedSource } from './componentBrowserMessages';

/**
 * Classify a per-source error message so the browser can tell an expired or invalid token apart from a generic failure.
 * Auth errors get a plain-language summary and an "Update token" fix; everything else keeps the raw message. The raw
 * text always stays available behind the row's "Details" so what GitLab actually returned is never hidden.
 *
 * @param rawError The error message stored for a source (e.g. `HTTP 401: {"error":"invalid_token",...}`).
 * @returns        `isAuth` when the message looks like a 401/403/token failure, and a `summary`: a short sentence for
 *                 auth errors, or the unchanged `rawError` otherwise.
 */
export function classifySourceError(rawError: string): { isAuth: boolean; summary: string } {
  const lower = rawError.toLowerCase();
  const isAuth =
    /\bhttp\s*40[13]\b/.test(lower) ||
    lower.includes('invalid_token') ||
    lower.includes('token is expired') ||
    lower.includes('unauthorized') ||
    lower.includes('forbidden');

  if (!isAuth) {
    return { isAuth: false, summary: rawError };
  }

  const summary = lower.includes('expired')
    ? 'Access token expired.'
    : 'GitLab rejected the access token.';
  return { isAuth: true, summary };
}

/**
 * Turn the cache's per-source errors into rows for the browser.
 *
 * Only sources that loaded no components get a row: one that failed but still has cached components keeps showing them.
 *
 * @param errors             Error message by source name, as the cache manager stores them.
 * @param sourcesWithContent Names of the sources that have components to show.
 * @returns                  One entry per failed, empty source, in the order given.
 */
export function failedSourcesOf(
  errors: Readonly<Record<string, string>>,
  sourcesWithContent: ReadonlySet<string>,
): FailedSource[] {
  return Object.entries(errors)
    .filter(([source]) => !sourcesWithContent.has(source))
    .map(([source, raw]) => ({ source, raw, ...classifySourceError(raw) }));
}

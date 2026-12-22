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
 * Every error gets a row. One whose source still has components is marked `partial`: some may be missing, or kept from an
 * earlier load.
 *
 * @param errors             Error message by source name, as the cache manager stores them.
 * @param sourcesWithContent Names of the groups that have components to show. A group is named for the part of a
 *                           component's `source` before the first `/`, so a source name is compared the same way.
 * @returns                  One entry per error, in the order given.
 */
export function failedSourcesOf(
  errors: Readonly<Record<string, string>>,
  sourcesWithContent: ReadonlySet<string>,
): FailedSource[] {
  return Object.entries(errors).map(([source, raw]) => ({
    source,
    raw,
    ...classifySourceError(raw),
    ...(sourcesWithContent.has(source.split('/')[0]) ? { partial: true as const } : {}),
  }));
}

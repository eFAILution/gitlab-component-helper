/**
 * Fetch failures from a validation run, grouped by host and cause.
 */

import { fetchFailureHint } from '../../errors';
import { cleanName } from './sanitize';
import type { ValidationRunner } from './validation';

export interface FetchFailureGroup {
  host: string;
  reason: string;
  errorCode?: string;
  statusCode?: number;
  requests: number;
  hint: string;
}

/**
 * Groups a run's fetch failures by host and cause, so a single TLS or VPN problem reads as one blocker, not one per
 * component.
 *
 * @param runner - The validation run that recorded the failures.
 * @returns One group per host and cause, with how many requests failed and a hint for fixing it.
 */
export function groupFetchFailures(runner: Pick<ValidationRunner, 'fetchFailures'>): FetchFailureGroup[] {
  const groups = new Map<string, FetchFailureGroup>();
  for (const { host, failure } of runner.fetchFailures().values()) {
    const key = `${host}\0${failure.kind}\0${failure.code ?? ''}\0${failure.statusCode ?? ''}`;
    const group = groups.get(key);
    if (group) {
      group.requests++;
      continue;
    }
    const cleanHost = cleanName(host);
    groups.set(key, {
      host: cleanHost,
      reason: failure.kind,
      ...(failure.code ? { errorCode: failure.code } : {}),
      ...(failure.statusCode ? { statusCode: failure.statusCode } : {}),
      requests: 1,
      hint: fetchFailureHint(failure, cleanHost),
    });
  }
  return [...groups.values()];
}

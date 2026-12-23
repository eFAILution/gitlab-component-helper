/**
 * The "a new version is out" notice of `gitlab-ci-check`. It looks up npm's `latest` tag at most about once a day, in
 * parallel with the real work, and prints one line on stderr. It never throws, never changes the exit code and never
 * sends anything about the user or their files: the request is a plain GET of one public URL.
 */

import type { StoragePort } from '../core/ports';
import { compareSemver } from '../utils/semver';

export const UPDATE_CHECK_URL = 'https://registry.npmjs.org/-/package/gitlab-ci-check/dist-tags';
export const UPDATE_STATE_KEY = 'cli-update-check';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** How long the end of a run waits for a lookup that is still going. */
export const UPDATE_WAIT_MS = 500;
const SUCCESS_RECHECK_MS = DAY_MS;
const FAILURE_RECHECK_MS = HOUR_MS;
const REMINDER_MS = 7 * DAY_MS;
/** Anything else is printed to a terminal, so only a plain `X.Y.Z` gets through. */
const PLAIN_VERSION = /^\d+\.\d+\.\d+$/;
const DEV_VERSION = '0.0.0-dev';

/** What the check remembers between runs. */
export interface UpdateState {
  /** When the registry may be asked again, in epoch milliseconds. */
  nextCheckAt: number;
  /** The newest version the registry named. */
  latest?: string;
  /** The version the notice last named, and when, so it prints once per version. */
  notifiedVersion?: string;
  notifiedAt?: number;
}

/** Everything the check touches outside itself, so tests need no network, clock or disk. */
export interface UpdateCheckDeps {
  fetch: typeof fetch;
  now: () => number;
  storage: StoragePort;
}

/** The inputs that decide whether the check runs at all. */
export interface UpdateCheckGate {
  /** `false` when `--no-update-check` was given. */
  enabled: boolean;
  env: NodeJS.ProcessEnv;
  stdoutIsTTY: boolean;
  stderrIsTTY: boolean;
  /** The running CLI's version. */
  version: string;
}

/**
 * Tells whether the check may run. When it may not, there is no network call and no file read or write.
 *
 * @param gate - The option, the environment, the terminals and the running version.
 * @returns `true` only for an interactive run of a released version that nobody turned the check off for.
 */
export function updateCheckEnabled(gate: UpdateCheckGate): boolean {
  const { env } = gate;
  if (!gate.enabled || env.GCH_NO_UPDATE_CHECK || env.NO_UPDATE_NOTIFIER) return false;
  if (env.CI && env.CI !== '0' && env.CI.toLowerCase() !== 'false') return false;
  if (!gate.stdoutIsTTY || !gate.stderrIsTTY) return false;
  return gate.version !== DEV_VERSION && PLAIN_VERSION.test(gate.version);
}

/**
 * Reads the stored state, treating anything odd as empty: a wrong shape, a version that isn't plain `X.Y.Z`, or a
 * time later than this code would ever have written.
 *
 * @param value - What storage returned.
 * @param now - The current time.
 * @returns The state, or an empty one when any field failed validation.
 */
function readState(value: unknown, now: number): UpdateState {
  const empty: UpdateState = { nextCheckAt: 0 };
  if (typeof value !== 'object' || value === null) return empty;
  const stored: Record<string, unknown> = { ...value };
  const validTime = (field: unknown, latestAllowed: number): field is number | undefined =>
    field === undefined || (typeof field === 'number' && Number.isFinite(field) && field <= latestAllowed);
  const validVersion = (field: unknown): field is string | undefined =>
    field === undefined || (typeof field === 'string' && PLAIN_VERSION.test(field));
  const { nextCheckAt, latest, notifiedVersion, notifiedAt } = stored;
  // One bad field means the file can't be trusted, so none of it is used.
  if (nextCheckAt === undefined || !validTime(nextCheckAt, now + SUCCESS_RECHECK_MS) || !validTime(notifiedAt, now)) return empty;
  if (!validVersion(latest) || !validVersion(notifiedVersion)) return empty;
  return { nextCheckAt, latest, notifiedVersion, notifiedAt };
}

/**
 * Asks the registry for npm's `latest` tag.
 *
 * @param fetchFn - The `fetch` to use.
 * @param signal - Aborts the request.
 * @returns A plain `X.Y.Z` version.
 * @throws {Error} For a failed request, a bad status or a payload without a plain `latest`.
 */
async function fetchLatest(fetchFn: typeof fetch, signal: AbortSignal): Promise<string> {
  // A fetch that ignores the signal would still hold the run up, so the abort ends the wait too.
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('update check timed out')), { once: true });
  });
  const lookup = (async () => {
    const response = await fetchFn(UPDATE_CHECK_URL, { redirect: 'error', signal });
    if (!response.ok) throw new Error(`registry answered ${response.status}`);
    const tags: unknown = JSON.parse(await response.text());
    const latest = typeof tags === 'object' && tags !== null ? (tags as Record<string, unknown>).latest : undefined;
    if (typeof latest !== 'string' || !PLAIN_VERSION.test(latest)) throw new Error('registry named no plain latest version');
    return latest;
  })();
  lookup.catch(() => undefined);
  return Promise.race([lookup, aborted]);
}

/**
 * Picks the command that updates the CLI the way it was started.
 *
 * @param env - The process environment; npm sets `npm_command` for what it runs.
 * @returns `npx` for `npm exec`, a dev dependency install for package scripts, else a global install.
 */
function updateCommand(env: NodeJS.ProcessEnv): string {
  switch (env.npm_command) {
    case 'exec':
      return 'npx gitlab-ci-check@latest';
    case 'run-script':
    case 'test':
      return 'npm install -D gitlab-ci-check@latest';
    default:
      return 'npm install -g gitlab-ci-check@latest';
  }
}

/** A lookup in progress; see {@link startUpdateCheck}. */
export interface UpdateCheck {
  /**
   * Waits at most {@link UPDATE_WAIT_MS} more for the lookup, then aborts it.
   *
   * @returns The line to print, or `undefined` when there is nothing to say.
   */
  finish(): Promise<string | undefined>;
}

/**
 * Starts the lookup, so it runs while the files are checked. Nothing here throws or rejects, including for storage
 * that can't be read or written.
 *
 * @param version - The running CLI's version, plain `X.Y.Z`.
 * @param env - The process environment, for the update command.
 * @param deps - `fetch`, the clock and storage.
 * @returns The lookup, to finish after the results are printed.
 */
export function startUpdateCheck(version: string, env: NodeJS.ProcessEnv, deps: UpdateCheckDeps): UpdateCheck {
  const controller = new AbortController();
  const save = async (state: UpdateState): Promise<void> => {
    try {
      await deps.storage.update(UPDATE_STATE_KEY, state);
    } catch {
      // An unwritable cache directory only means the check runs again next time.
    }
  };
  const lookup = (async (): Promise<UpdateState> => {
    const startedAt = deps.now();
    let state: UpdateState;
    try {
      state = readState(await deps.storage.get(UPDATE_STATE_KEY), startedAt);
    } catch {
      state = readState(undefined, startedAt);
    }
    if (startedAt < state.nextCheckAt) return state;
    try {
      state = { ...state, latest: await fetchLatest(deps.fetch, controller.signal), nextCheckAt: deps.now() + SUCCESS_RECHECK_MS };
    } catch {
      // Keep the old `latest`; ask again sooner than after a success.
      state = { ...state, nextCheckAt: deps.now() + FAILURE_RECHECK_MS };
    }
    await save(state);
    return state;
  })().catch((): UpdateState => ({ nextCheckAt: 0 }));

  return {
    finish: async () => {
      let timer: NodeJS.Timeout | undefined;
      const waited = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, UPDATE_WAIT_MS);
      });
      const early = await Promise.race([lookup, waited.then(() => undefined)]);
      clearTimeout(timer);
      if (!early) controller.abort();
      const state = early ?? (await lookup);
      const { latest } = state;
      if (!latest || (compareSemver(version, latest) ?? 0) >= 0) return undefined;
      const now = deps.now();
      const recentlyTold = state.notifiedVersion === latest && state.notifiedAt !== undefined && now - state.notifiedAt < REMINDER_MS;
      if (recentlyTold) return undefined;
      await save({ ...state, notifiedVersion: latest, notifiedAt: now });
      return `gitlab-ci-check ${latest} is out (you have ${version}). Run: ${updateCommand(env)}`;
    },
  };
}

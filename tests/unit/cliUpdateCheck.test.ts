// @mocha
/**
 * The update notice of `gitlab-ci-check`: when it runs, what it accepts from the registry, how often it asks and
 * tells, and that nothing it does can hurt a run.
 */

import * as assert from 'node:assert/strict';
import type { StoragePort } from '../../src/core/ports';
import {
  startUpdateCheck,
  updateCheckEnabled,
  UPDATE_CHECK_URL,
  UPDATE_STATE_KEY,
  UPDATE_WAIT_MS,
  type UpdateCheckGate,
  type UpdateState,
} from '../../src/cli/updateCheck';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = 1_800_000_000_000;

interface Harness {
  calls: Array<{ url: string; init?: RequestInit }>;
  writes: UpdateState[];
  reads: number;
  state: unknown;
  clock: { now: number };
}

/**
 * Builds fakes for fetch, the clock and storage.
 *
 * @param answer - What the registry returns; a function can throw, or return a promise that never settles.
 * @param state - What storage holds at the start.
 * @returns The harness, and the dependencies to hand to the check.
 */
function harness(answer: () => Response | Promise<Response>, state?: unknown) {
  const h: Harness = { calls: [], writes: [], reads: 0, state, clock: { now: NOW } };
  const storage: StoragePort = {
    get: async <T>() => {
      h.reads += 1;
      return h.state as T | undefined;
    },
    update: async (_key, value) => {
      h.writes.push(value as UpdateState);
      h.state = value;
    },
  };
  const fetchFn = ((url: string, init?: RequestInit) => {
    h.calls.push({ url, init });
    return Promise.resolve(answer());
  }) as typeof fetch;
  return { h, deps: { fetch: fetchFn, now: () => h.clock.now, storage } };
}

const tags = (latest: unknown) => () => new Response(JSON.stringify({ latest }));

/**
 * Runs one check to its end.
 *
 * @param version - The running version.
 * @param answer - The registry's answer.
 * @param state - Stored state.
 * @param env - Environment for the update command.
 * @returns The harness and the printed line.
 */
async function run(version: string, answer: () => Response | Promise<Response>, state?: unknown, env: NodeJS.ProcessEnv = {}) {
  const { h, deps } = harness(answer, state);
  const notice = await startUpdateCheck(version, env, deps).finish();
  return { h, notice };
}

const gate = (overrides: Partial<UpdateCheckGate> = {}): UpdateCheckGate => ({
  enabled: true,
  env: {},
  stdoutIsTTY: true,
  stderrIsTTY: true,
  version: '0.26.0',
  ...overrides,
});

suite('CLI update check: when it runs', () => {
  test('runs for an interactive run of a released version', () => {
    assert.equal(updateCheckEnabled(gate()), true);
  });

  const off: Array<[string, Partial<UpdateCheckGate>]> = [
    ['--no-update-check', { enabled: false }],
    ['GCH_NO_UPDATE_CHECK', { env: { GCH_NO_UPDATE_CHECK: '1' } }],
    ['NO_UPDATE_NOTIFIER', { env: { NO_UPDATE_NOTIFIER: '1' } }],
    ['CI set', { env: { CI: 'true' } }],
    ['CI=1', { env: { CI: '1' } }],
    ['stdout is not a terminal', { stdoutIsTTY: false }],
    ['stderr is not a terminal', { stderrIsTTY: false }],
    ['the dev fallback version', { version: '0.0.0-dev' }],
    ['a pre-release version', { version: '0.27.0-rc.1' }],
    ['a version with a prefix', { version: 'v0.26.0' }],
  ];
  off.forEach(([name, overrides]) => {
    test(`is off for ${name}`, () => {
      assert.equal(updateCheckEnabled(gate(overrides)), false);
    });
  });

  test('treats empty, 0 and false as unset', () => {
    for (const env of [{ CI: '' }, { CI: '0' }, { CI: 'false' }, { GCH_NO_UPDATE_CHECK: '' }, { NO_UPDATE_NOTIFIER: '' }]) {
      assert.equal(updateCheckEnabled(gate({ env })), true, JSON.stringify(env));
    }
  });
});

suite('CLI update check: what it prints', () => {
  test('names a newer version and asks for nothing else', async () => {
    const { h, notice } = await run('0.26.0', tags('0.28.0'));
    assert.equal(notice, 'gitlab-ci-check 0.28.0 is out (you have 0.26.0). Run: npm install -g gitlab-ci-check@latest');
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].url, UPDATE_CHECK_URL);
    assert.equal(h.calls[0].init?.redirect, 'error');
    assert.equal(h.calls[0].init?.headers, undefined);
    assert.equal(h.calls[0].init?.body, undefined);
  });

  test('says nothing for the same or an older registry version', async () => {
    assert.equal((await run('0.26.0', tags('0.26.0'))).notice, undefined);
    assert.equal((await run('0.26.0', tags('0.25.9'))).notice, undefined);
  });

  test('compares numbers, not strings', async () => {
    assert.ok((await run('0.9.0', tags('0.10.0'))).notice);
    assert.equal((await run('0.10.0', tags('0.9.0'))).notice, undefined);
  });

  test('picks the command from how the CLI was started', async () => {
    const commands: Array<[string | undefined, string]> = [
      ['exec', 'npx gitlab-ci-check@latest'],
      ['run-script', 'npm install -D gitlab-ci-check@latest'],
      ['test', 'npm install -D gitlab-ci-check@latest'],
      ['install', 'npm install -g gitlab-ci-check@latest'],
      [undefined, 'npm install -g gitlab-ci-check@latest'],
    ];
    for (const [npmCommand, expected] of commands) {
      const { notice } = await run('0.26.0', tags('0.28.0'), undefined, npmCommand ? { npm_command: npmCommand } : {});
      assert.ok(notice?.endsWith(`Run: ${expected}`), `${npmCommand}: ${notice}`);
    }
  });
});

suite('CLI update check: bad answers', () => {
  const bad: Array<[string, () => Response | Promise<Response>]> = [
    ['not JSON', () => new Response('<html>nope</html>')],
    ['no latest', () => new Response(JSON.stringify({ next: '1.0.0' }))],
    ['a null body', () => new Response('null')],
    ['an escape sequence in latest', tags('9.9.9\u001b[2J')],
    ['a pre-release latest', tags('9.9.9-rc.1')],
    ['a number for latest', tags(9)],
    ['HTTP 500', () => new Response('{"latest":"9.9.9"}', { status: 500 })],
    ['a network error', () => Promise.reject(new Error('ECONNRESET'))],
  ];
  bad.forEach(([name, answer]) => {
    test(`prints nothing and retries in an hour after ${name}`, async () => {
      const { h, notice } = await run('0.26.0', answer);
      assert.equal(notice, undefined);
      assert.equal(h.writes.length, 1);
      assert.equal(h.writes[0].nextCheckAt, NOW + HOUR);
      assert.equal(h.writes[0].latest, undefined);
    });
  });

  test('a fetch that throws synchronously is a failure too', async () => {
    const { h, deps } = harness(tags('1.0.0'));
    deps.fetch = (() => {
      throw new Error('boom');
    }) as typeof fetch;
    assert.equal(await startUpdateCheck('0.26.0', {}, deps).finish(), undefined);
    assert.equal(h.writes[0].nextCheckAt, NOW + HOUR);
  });

  test('a fetch that never answers returns within the cap and is aborted', async () => {
    let signal: AbortSignal | undefined;
    const { h, deps } = harness(tags('1.0.0'));
    deps.fetch = ((_url: string, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>(() => undefined);
    }) as typeof fetch;
    const started = Date.now();
    const notice = await startUpdateCheck('0.26.0', {}, deps).finish();
    assert.equal(notice, undefined);
    assert.ok(Date.now() - started < UPDATE_WAIT_MS + 400);
    assert.equal(signal?.aborted, true);
    assert.equal(h.writes[0].nextCheckAt, NOW + HOUR);
  });

  test('keeps the old latest after a failure, and still tells about it', async () => {
    const state = { nextCheckAt: NOW - 1, latest: '0.28.0' };
    const { h, notice } = await run('0.26.0', () => new Response('x', { status: 503 }), state);
    assert.ok(notice?.includes('0.28.0'));
    assert.equal(h.writes[0].latest, '0.28.0');
    assert.equal(h.writes[0].nextCheckAt, NOW + HOUR);
  });
});

suite('CLI update check: how often', () => {
  test('rechecks after 24 hours on success', async () => {
    const { h } = await run('0.26.0', tags('0.26.0'));
    assert.equal(h.writes[0].nextCheckAt, NOW + DAY);
    assert.equal(h.writes[0].latest, '0.26.0');
    assert.equal(h.state && (h.state as UpdateState).nextCheckAt, NOW + DAY);
  });

  test('does not ask before nextCheckAt, and uses the stored latest', async () => {
    const { h, notice } = await run('0.26.0', tags('9.9.9'), { nextCheckAt: NOW + HOUR, latest: '0.28.0' });
    assert.equal(h.calls.length, 0);
    assert.ok(notice?.includes('0.28.0'));
  });

  test('asks again once nextCheckAt has passed', async () => {
    const { h } = await run('0.26.0', tags('0.27.0'), { nextCheckAt: NOW - 1, latest: '0.26.0' });
    assert.equal(h.calls.length, 1);
  });

  test('tells once per version', async () => {
    const state = { nextCheckAt: NOW + HOUR, latest: '0.28.0', notifiedVersion: '0.28.0', notifiedAt: NOW - DAY };
    const { h, notice } = await run('0.26.0', tags('0.28.0'), state);
    assert.equal(notice, undefined);
    assert.equal(h.writes.length, 0);
  });

  test('reminds after seven days', async () => {
    const state = { nextCheckAt: NOW + HOUR, latest: '0.28.0', notifiedVersion: '0.28.0', notifiedAt: NOW - 7 * DAY };
    const { h, notice } = await run('0.26.0', tags('0.28.0'), state);
    assert.ok(notice);
    assert.equal(h.writes[0].notifiedAt, NOW);
  });

  test('tells about a newer version at once, and stores what it told', async () => {
    const state = { nextCheckAt: NOW + HOUR, latest: '0.29.0', notifiedVersion: '0.28.0', notifiedAt: NOW - HOUR };
    const { h, notice } = await run('0.26.0', tags('0.29.0'), state);
    assert.ok(notice?.includes('0.29.0'));
    assert.equal(h.writes[0].notifiedVersion, '0.29.0');
    assert.equal(h.writes[0].notifiedAt, NOW);
  });

  test('reads and writes one key', async () => {
    const { h, deps } = harness(tags('0.28.0'));
    const keys: string[] = [];
    const storage = deps.storage;
    deps.storage = {
      get: (key) => (keys.push(key), storage.get(key)),
      update: (key, value) => (keys.push(key), storage.update(key, value)),
    };
    await startUpdateCheck('0.26.0', {}, deps).finish();
    assert.deepEqual([...new Set(keys)], [UPDATE_STATE_KEY]);
    assert.ok(h.writes.length > 0);
  });
});

suite('CLI update check: odd state and failing storage', () => {
  const odd: Array<[string, unknown]> = [
    ['a string', 'nope'],
    ['an array of junk', [1, 2]],
    ['a non-number time', { nextCheckAt: 'soon', latest: '0.28.0' }],
    ['a far-future time', { nextCheckAt: NOW + 400 * DAY, latest: '0.99.0' }],
    ['a latest with an escape sequence', { nextCheckAt: NOW + HOUR, latest: '9.9.9\u001b[2J' }],
  ];
  odd.forEach(([name, state]) => {
    test(`treats ${name} as empty and asks the registry`, async () => {
      const { h, notice } = await run('0.26.0', tags('0.27.0'), state);
      assert.equal(h.calls.length, 1);
      assert.ok(notice?.includes('0.27.0'));
      assert.ok(!notice?.includes('\u001b'));
    });
  });

  test('ignores a notifiedAt in the future', async () => {
    const state = { nextCheckAt: NOW + HOUR, latest: '0.28.0', notifiedVersion: '0.28.0', notifiedAt: NOW + 400 * DAY };
    assert.ok((await run('0.26.0', tags('0.28.0'), state)).notice);
  });

  test('survives storage that throws on read and write', async () => {
    const { h, deps } = harness(tags('0.28.0'));
    deps.storage = {
      get: () => Promise.reject(new Error('EACCES')),
      update: () => Promise.reject(new Error('EROFS')),
    };
    const notice = await startUpdateCheck('0.26.0', {}, deps).finish();
    assert.ok(notice?.includes('0.28.0'));
    assert.equal(h.calls.length, 1);
  });

  test('survives storage that throws synchronously', async () => {
    const { deps } = harness(tags('0.28.0'));
    deps.storage = {
      get: () => {
        throw new Error('EIO');
      },
      update: () => {
        throw new Error('EIO');
      },
    };
    assert.ok(await startUpdateCheck('0.26.0', {}, deps).finish());
  });
});

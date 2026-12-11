// @mocha
/**
 * Tests src/utils/lintPool.ts: bounded concurrency, cancellation, and keeping one item's failure from losing the
 * others' results.
 */

import * as assert from 'node:assert/strict';
import { runLintPool, type LintPoolOptions } from '../../src/utils/lintPool';

class FatalError extends Error {}

function options(signal: AbortSignal, errors: unknown[] = []): LintPoolOptions {
  return {
    concurrency: 2,
    signal,
    isFatal: error => error instanceof FatalError,
    onError: error => errors.push(error),
  };
}

const tick = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

suite('runLintPool', () => {
  test('returns results in item order with at most `concurrency` tasks running', async () => {
    let running = 0;
    let peak = 0;
    const results = await runLintPool([1, 2, 3, 4, 5], async item => {
      running++;
      peak = Math.max(peak, running);
      await tick();
      running--;
      return item * 10;
    }, options(new AbortController().signal));

    assert.deepEqual(results, [10, 20, 30, 40, 50]);
    assert.equal(peak, 2);
  });

  test('skips a failed item, reports it, and keeps the rest', async () => {
    const errors: unknown[] = [];
    const results = await runLintPool([1, 2, 3], async item => {
      if (item === 2) throw new Error('timed out');
      return item;
    }, options(new AbortController().signal, errors));

    assert.deepEqual(results, [1, 3]);
    assert.equal(errors.length, 1);
  });

  test('stops starting tasks and rethrows on a fatal error', async () => {
    const started: number[] = [];
    await assert.rejects(runLintPool([1, 2, 3, 4, 5, 6], async item => {
      started.push(item);
      await tick();
      if (item === 1) throw new FatalError('not found');
      return item;
    }, options(new AbortController().signal)), FatalError);

    assert.ok(started.length < 6, `started ${started.join(',')}`);
  });

  test('stops starting tasks once cancelled, aborts running ones, and rejects with the reason', async () => {
    const controller = new AbortController();
    const started: number[] = [];
    let runningSignalAborted = false;
    const run = runLintPool([1, 2, 3, 4, 5, 6], async (item, signal) => {
      started.push(item);
      if (item === 2) controller.abort(new Error('document changed'));
      await tick();
      runningSignalAborted ||= signal.aborted;
      return item;
    }, options(controller.signal));

    await assert.rejects(run, /document changed/);
    assert.deepEqual(started, [1, 2]);
    assert.ok(runningSignalAborted);
  });

  test('does nothing when already cancelled', async () => {
    const controller = new AbortController();
    controller.abort(new Error('closed'));
    let calls = 0;

    await assert.rejects(runLintPool([1, 2], async () => ++calls, options(controller.signal)), /closed/);
    assert.equal(calls, 0);
  });
});

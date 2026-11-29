// @mocha
import * as assert from 'node:assert/strict';
import { mock } from 'node:test';
import { createCoalescedWriter } from '../../src/utils/coalescedWriter';

const DELAY_MS = 2000;

suite('createCoalescedWriter', () => {
  setup(() => mock.timers.enable({ apis: ['setTimeout'] }));
  teardown(() => mock.timers.reset());

  test('turns a burst of requests into one write after the delay', () => {
    let writes = 0;
    const writer = createCoalescedWriter(async () => { writes += 1; }, DELAY_MS);

    writer.schedule();
    writer.schedule();
    mock.timers.tick(DELAY_MS - 1);
    writer.schedule();
    assert.equal(writes, 0);

    mock.timers.tick(1);
    assert.equal(writes, 1);
  });

  test('writes again for a request that comes after a write', () => {
    let writes = 0;
    const writer = createCoalescedWriter(async () => { writes += 1; }, DELAY_MS);

    writer.schedule();
    mock.timers.tick(DELAY_MS);
    writer.schedule();
    mock.timers.tick(DELAY_MS);

    assert.equal(writes, 2);
  });

  test('flush runs a pending write at once and the timer does not write a second time', async () => {
    let writes = 0;
    const writer = createCoalescedWriter(async () => { writes += 1; }, DELAY_MS);

    writer.schedule();
    await writer.flush();
    mock.timers.tick(DELAY_MS);

    assert.equal(writes, 1);
  });

  test('flush with nothing pending does not write', async () => {
    let writes = 0;
    const writer = createCoalescedWriter(async () => { writes += 1; }, DELAY_MS);

    await writer.flush();

    assert.equal(writes, 0);
  });

  test('cancel drops a pending write', () => {
    let writes = 0;
    const writer = createCoalescedWriter(async () => { writes += 1; }, DELAY_MS);

    writer.schedule();
    writer.cancel();
    mock.timers.tick(DELAY_MS);

    assert.equal(writes, 0);
  });
});

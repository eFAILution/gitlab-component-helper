// @mocha
import * as assert from 'node:assert/strict';
import { createRequestTracker } from '../../src/webview/ui/browser/requestTracker';

suite('request tracker', () => {
  test('counts requests in flight and settles them', () => {
    const tracker = createRequestTracker();
    const generation = tracker.start();
    tracker.start();
    assert.equal(tracker.inFlight(), 2);
    assert.equal(tracker.settle(generation), true);
    assert.equal(tracker.inFlight(), 1);
  });

  test('ignores a response from before a reset and keeps the new count', () => {
    const tracker = createRequestTracker();
    const old = tracker.start();
    tracker.reset();
    const fresh = tracker.start();
    assert.notEqual(old, fresh);
    assert.equal(tracker.settle(old), false);
    assert.equal(tracker.inFlight(), 1);
    assert.equal(tracker.settle(fresh), true);
    assert.equal(tracker.inFlight(), 0);
  });

  test('a message without a generation is treated as stale', () => {
    const tracker = createRequestTracker();
    tracker.start();
    assert.equal(tracker.settle(undefined), false);
  });
});

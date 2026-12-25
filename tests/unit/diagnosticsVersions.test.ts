// @mocha
import * as assert from 'node:assert/strict';
import type { FixableItem } from '../../src/core/validation/fixPlan';
import { createDiagnosticsVersionTracker, selectFreshItems, versionSetKey } from '../../src/providers/diagnosticsVersions';

suite('diagnostics version tracker', () => {
  test('is fresh only for the version the diagnostics were computed for', () => {
    const tracker = createDiagnosticsVersionTracker();
    tracker.record('file:///a', 3);
    assert.equal(tracker.isFresh('file:///a', 3), true);
    assert.equal(tracker.isFresh('file:///a', 4), false);
  });

  test('is not fresh when nothing was recorded or after forget', () => {
    const tracker = createDiagnosticsVersionTracker();
    assert.equal(tracker.isFresh('file:///a', 1), false);
    tracker.record('file:///a', 1);
    tracker.forget('file:///a');
    assert.equal(tracker.isFresh('file:///a', 1), false);
  });
});

suite('selectFreshItems', () => {
  const inputItem: FixableItem = { range: { line: 0, startCol: 0, endCol: 1 }, metadata: { code: 'unknown-input', includeIndex: 0, componentName: 'c', componentUrl: 'u', unknownInput: 'a', availableInputs: [], unusedInputs: [], unknownInputs: ['a'], componentInputs: [], currentInputOnly: true, suggestion: 'b' } };
  const versionItem: FixableItem = { range: { line: 1, startCol: 0, endCol: 1 }, metadata: { code: 'outdated-component-version', componentUrl: 'u', currentVersion: '1.0.0', latestVersion: '2.0.0' } };

  test('drops everything when the input set is stale', () => {
    const tracker = createDiagnosticsVersionTracker();
    tracker.record('file:///a', 1);
    assert.deepStrictEqual(selectFreshItems([inputItem, versionItem], tracker, 'file:///a', 2), []);
  });

  test('judges the version set on its own', () => {
    const tracker = createDiagnosticsVersionTracker();
    tracker.record('file:///a', 2);
    tracker.record(versionSetKey('file:///a'), 1);
    assert.deepStrictEqual(selectFreshItems([inputItem, versionItem], tracker, 'file:///a', 2), [inputItem]);
  });
});

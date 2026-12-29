// @mocha
import * as assert from 'node:assert/strict';
import { countOutdated, scanComponentIncludes, summarizeIncludeLine, type DiagnosticFact } from '../../src/providers/componentIncludeScan';

const outdated = (line: number): DiagnosticFact => ({
  range: { line, startCol: 40, endCol: 45 },
  metadata: { code: 'outdated-component-version', componentUrl: 'u', currentVersion: '1.0.0', latestVersion: '2.0.0' },
});
const missing = (line: number): DiagnosticFact => ({
  range: { line, startCol: 0, endCol: 50 },
  metadata: { code: 'missing-required-input', includeIndex: 0, componentName: 'd', componentUrl: 'u', missingInput: 'env', inputDescription: '', inputType: 'string', providedInputs: [] },
});

suite('componentIncludeScan', () => {
  test('finds component include lines and names them', () => {
    const lines = ['include:', '  - component: gitlab.com/g/p/deploy@1.0.0', '  - local: a.yml', '  - component: $CI_SERVER_FQDN/g/p/build@~latest'];
    assert.deepStrictEqual(scanComponentIncludes(lines).map(({ line, name }) => ({ line, name })), [
      { line: 1, name: 'deploy' },
      { line: 3, name: 'build' },
    ]);
  });

  test('counts outdated findings only', () => {
    assert.equal(countOutdated([outdated(1), missing(1), outdated(4)]), 2);
  });

  test('summarizes the update and missing inputs on one include line', () => {
    const summary = summarizeIncludeLine(1, [outdated(1), missing(1), missing(1), missing(5)]);
    assert.equal(summary.update?.latestVersion, '2.0.0');
    assert.equal(summary.missingInputCount, 2);
    assert.deepStrictEqual(summarizeIncludeLine(9, [outdated(1)]), { update: undefined, missingInputCount: 0 });
  });
});

// @mocha
/**
 * The CI script extractor and its `yaml` package load from `out/shellcheck.js` on the first lint. These tests keep
 * them out of the activation bundle and check the lazy bundle exports what the provider calls.
 */

import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';

const requireNode = createRequire(__filename);
const boundary: unknown = requireNode('../../scripts/bundleBoundary');

function findBundleViolations(inputs: string[]): unknown[] {
  assert.ok(typeof boundary === 'object' && boundary !== null && 'findBundleViolations' in boundary);
  assert.equal(typeof boundary.findBundleViolations, 'function');
  const result: unknown = typeof boundary.findBundleViolations === 'function' ? boundary.findBundleViolations(inputs) : [];
  assert.ok(Array.isArray(result));
  return result;
}

const OUT_DIR = path.resolve(__dirname, '../../out');
const MAIN_BUNDLE = path.join(OUT_DIR, 'extension.js');
const SHELLCHECK_BUNDLE = path.join(OUT_DIR, 'shellcheck.js');
const built = fs.existsSync(MAIN_BUNDLE) && fs.existsSync(SHELLCHECK_BUNDLE);

suite('ShellCheck bundle boundary', () => {
  test('flags the extractor modules in the activation bundle', () => {
    const violations = findBundleViolations([
      'src/shellcheckLoader.ts',
      'src/providers/shellCheckProvider.ts',
      'src/utils/shellcheckOutput.ts',
      'src/utils/shellScriptExtractor.ts',
      'src/utils/scriptVariables.ts',
      'src/utils/ciYamlNodes.ts',
    ]);

    assert.equal(violations.length, 3);
  });
});

(built ? suite : suite.skip)('built ShellCheck bundle', () => {
  test('keeps the extractor out of out/extension.js', () => {
    assert.ok(!/shellScriptExtractor/.test(fs.readFileSync(MAIN_BUNDLE, 'utf8')));
  });

  test('exports extractLintUnits from out/shellcheck.js', () => {
    const bundle: unknown = requireNode(SHELLCHECK_BUNDLE);

    assert.ok(typeof bundle === 'object' && bundle !== null && 'extractLintUnits' in bundle);
    assert.equal(typeof bundle.extractLintUnits, 'function');
  });
});

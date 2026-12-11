// @mocha
/**
 * The panel code and the `yaml` package load from `out/panels.js` on first use. These tests keep them out of the
 * activation bundle, and check that the two bundles share their stateful modules.
 */

import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { exposeSharedModules } from '../../src/sharedModules';
import { getRuntime } from '../../src/core/runtime';

const requireNode = createRequire(__filename);
const { findBundleViolations } = requireNode('../../scripts/bundleBoundary') as {
  findBundleViolations: (inputs: string[]) => string[];
};
const { SHARED_MODULES } = requireNode('../../esbuild.panels') as { SHARED_MODULES: string[] };

const OUT_DIR = path.resolve(__dirname, '../../out');
const MAIN_BUNDLE = path.join(OUT_DIR, 'extension.js');
const PANELS_BUNDLE = path.join(OUT_DIR, 'panels.js');
const built = fs.existsSync(MAIN_BUNDLE) && fs.existsSync(PANELS_BUNDLE);

suite('bundle boundary rules', () => {
  test('flag the yaml package, Preact and panel modules in the activation bundle', () => {
    const violations = findBundleViolations([
      'src/extension.ts',
      'node_modules/yaml/dist/index.js',
      'node_modules/preact/dist/preact.mjs',
      'src/providers/componentBrowserProvider.ts',
      'src/webview/views/Page.tsx',
      'src/webview/ui/browser/App.tsx',
    ]);

    assert.equal(violations.length, 5);
  });

  test('accept the modules the activation path uses', () => {
    const violations = findBundleViolations([
      'src/extension.ts',
      'src/panelsLoader.ts',
      'src/providers/hoverProvider.ts',
      'node_modules/js-yaml/dist/js-yaml.mjs',
      'src/webview/safeUrl.ts',
    ]);

    assert.deepStrictEqual(violations, []);
  });
});

suite('shared module registry', () => {
  test('lists the same modules the panels build leaves out', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../../src/sharedModules.ts'), 'utf8');
    const keys = [...source.matchAll(/^ {2}'([^']+)': /gm)].map((match) => match[1]);

    assert.deepStrictEqual([...keys].sort(), [...SHARED_MODULES].sort());
  });
});

(built ? suite : suite.skip)('built bundles', () => {
  test('keep the yaml package and Preact out of out/extension.js', () => {
    const main = fs.readFileSync(MAIN_BUNDLE, 'utf8');

    assert.ok(!/node_modules\/yaml\//.test(main), 'out/extension.js contains the yaml package');
    assert.ok(!/node_modules\/preact/.test(main), 'out/extension.js contains Preact');
  });

  test('load out/panels.js against the main bundle registry', () => {
    const moduleApi = requireNode('node:module') as { _load: (request: string, ...rest: unknown[]) => unknown };
    const originalLoad = moduleApi._load;
    moduleApi._load = (request, ...rest) => (request === 'vscode' ? {} : originalLoad.call(moduleApi, request, ...rest));
    try {
      exposeSharedModules();
      const panels = requireNode(PANELS_BUNDLE) as { ComponentBrowserProvider: unknown };

      assert.equal(typeof panels.ComponentBrowserProvider, 'function');
      assert.ok(getRuntime());
    } finally {
      moduleApi._load = originalLoad;
    }
  });
});

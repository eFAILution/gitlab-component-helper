/**
 * Rules for what may sit in the activation bundle. The panel code and the `yaml` package are only needed once a panel
 * opens, so they live in out/panels.js. A static import from the activation path would pull them back in.
 */

/** Input paths (as esbuild's metafile spells them) that must not be in the main bundle. */
const PANEL_ONLY_PATTERNS = [
  /node_modules\/yaml\//,
  /node_modules\/preact/,
  /^src\/providers\/componentBrowserProvider\.ts$/,
  /^src\/providers\/componentDetailsPanel\.ts$/,
  /^src\/providers\/componentInserter\.ts$/,
  /^src\/providers\/componentInsertionPoint\.ts$/,
  /^src\/webview\/(ui|views)\//,
];

/**
 * @param {string[]} mainInputs Input paths of the main bundle's metafile.
 * @returns {string[]} One message per input that should not be there.
 */
function findBundleViolations(mainInputs) {
  return mainInputs
    .filter((input) => PANEL_ONLY_PATTERNS.some((pattern) => pattern.test(input)))
    .map((input) => `${input} is panel-only code but is in out/extension.js. Load it through src/panelsLoader.ts.`);
}

module.exports = { findBundleViolations, PANEL_ONLY_PATTERNS };

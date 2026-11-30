import * as path from 'path';
import type * as ShellCheck from './shellcheck/entry';

type ShellCheckModule = typeof ShellCheck;

let loaded: ShellCheckModule | undefined;

/**
 * @param value - What `require` returned for the bundle.
 * @returns `true` when it exports the extractor.
 */
function isShellCheckModule(value: unknown): value is ShellCheckModule {
  return typeof value === 'object' && value !== null && 'extractLintUnits' in value
    && typeof value.extractLintUnits === 'function';
}

/**
 * The script extractor and its `yaml` package, loaded from `out/shellcheck.js` on the first lint. Nothing on the
 * activation path may import them directly: `scripts/bundleBoundary.js` fails the build if it does.
 */
export function loadShellCheck(): ShellCheckModule {
  if (loaded) return loaded;
  // Built from a variable so esbuild leaves the require alone instead of bundling the file in.
  const bundlePath = path.join(__dirname, 'shellcheck.js');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const bundle: unknown = require(bundlePath);
  if (!isShellCheckModule(bundle)) throw new Error(`${bundlePath} does not export extractLintUnits`);
  loaded = bundle;
  return loaded;
}

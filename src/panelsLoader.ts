import * as path from 'path';
import type * as Panels from './panels/entry';
import { exposeSharedModules } from './sharedModules';

type PanelsModule = typeof Panels;

let loaded: PanelsModule | undefined;

/**
 * The panel code, loaded from `out/panels.js` on first use. Nothing on the activation path may import the panel
 * modules directly: `scripts/bundleBoundary.js` fails the build if it does.
 */
export function loadPanels(): PanelsModule {
  if (loaded) return loaded;
  exposeSharedModules();
  // Built from a variable so esbuild leaves the require alone instead of bundling the file in.
  const panelsPath = path.join(__dirname, 'panels.js');
  // A synchronous load is the point: the call sites are synchronous, and `import()` would need ESM output.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  loaded = require(panelsPath) as PanelsModule;
  return loaded;
}

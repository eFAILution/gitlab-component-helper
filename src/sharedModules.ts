import * as runtime from './core/runtime';
import * as logger from './utils/logger';
import * as requestDeduplicator from './utils/requestDeduplicator';
import * as performanceMonitor from './utils/performanceMonitor';
import * as componentService from './services/component/componentService';
import * as componentCacheManager from './services/cache/componentCacheManager';
import * as errorTypes from './errors/types';
import * as errorGuards from './errors/guards';
import * as fetchFailure from './errors/fetchFailure';

/** Must match the key `esbuild.panels.js` uses to look the modules up. */
export const SHARED_REGISTRY_KEY = 'gitlab-component-helper.sharedModules';

/**
 * Modules that hold state, keyed by their path under `src/`. The panels bundle reads these instead of bundling its
 * own copies, so both bundles share one runtime, logger, cache and set of error classes. The list is in
 * `esbuild.panels.js` too.
 */
const SHARED_MODULES: Record<string, object> = {
  'core/runtime': runtime,
  'utils/logger': logger,
  'utils/requestDeduplicator': requestDeduplicator,
  'utils/performanceMonitor': performanceMonitor,
  'services/component/componentService': componentService,
  'services/cache/componentCacheManager': componentCacheManager,
  'errors/types': errorTypes,
  'errors/guards': errorGuards,
  'errors/fetchFailure': fetchFailure,
};

/** Make the modules readable by the panels bundle. Call before requiring it. */
export function exposeSharedModules(): void {
  (globalThis as Record<symbol, unknown>)[Symbol.for(SHARED_REGISTRY_KEY)] = SHARED_MODULES;
}

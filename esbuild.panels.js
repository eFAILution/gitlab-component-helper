/**
 * Build config for the lazily loaded panel bundle (`out/panels.js`): the Component Browser, the details panel, the
 * insertion code and its `yaml` package. `extension.ts` requires it on first use, so none of it loads at activation.
 *
 * Modules that hold state (the runtime ports, the logger, the service and cache singletons, the error classes) must be
 * the same instance in both bundles. They are left out of this bundle and read from the main bundle's registry
 * (`src/sharedModules.ts`) instead, which `src/panelsLoader.ts` fills in before this file loads.
 */
const path = require('path');

/** Paths under `src/`, without extension. Keep in step with the keys in `src/sharedModules.ts`. */
const SHARED_MODULES = [
  'core/runtime',
  'utils/logger',
  'utils/requestDeduplicator',
  'utils/performanceMonitor',
  'services/component/componentService',
  'services/cache/componentCacheManager',
  'errors/types',
  'errors/guards',
  'errors/fetchFailure',
];

const SHARED_REGISTRY_KEY = 'gitlab-component-helper.sharedModules';
const SHARED_NAMESPACE = 'shared-module';

function sharedKey(resolvedPath) {
  const relative = path.relative(path.resolve('src'), resolvedPath).split(path.sep).join('/');
  const key = relative.replace(/\.[cm]?[jt]sx?$/, '');
  return SHARED_MODULES.includes(key) ? key : undefined;
}

/**
 * Replaces every import of a shared module with a read from the main bundle's registry.
 *
 * @type {import('esbuild').Plugin}
 */
const sharedModulesPlugin = {
  name: 'shared-modules',
  setup(build) {
    build.onResolve({ filter: /^\.{1,2}\// }, async (args) => {
      if (args.pluginData === 'shared-modules-probe') return undefined;
      const resolved = await build.resolve(args.path, {
        importer: args.importer,
        resolveDir: args.resolveDir,
        kind: args.kind,
        pluginData: 'shared-modules-probe',
      });
      const key = resolved.errors.length === 0 ? sharedKey(resolved.path) : undefined;
      return key ? { path: key, namespace: SHARED_NAMESPACE } : undefined;
    });
    build.onLoad({ filter: /.*/, namespace: SHARED_NAMESPACE }, (args) => ({
      loader: 'js',
      contents: [
        `const shared = globalThis[Symbol.for(${JSON.stringify(SHARED_REGISTRY_KEY)})];`,
        `const mod = shared && shared[${JSON.stringify(args.path)}];`,
        `if (!mod) throw new Error('Shared module ${args.path} was not registered by the main bundle');`,
        'module.exports = mod;',
      ].join('\n'),
    }));
  },
};

/**
 * @param {{ production?: boolean }} [options]
 * @returns {import('esbuild').BuildOptions}
 */
function panelsConfig({ production = false } = {}) {
  return {
    entryPoints: ['src/panels/entry.ts'],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    outfile: 'out/panels.js',
    external: ['vscode'],
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    logLevel: 'silent',
    treeShaking: true,
    metafile: true,
    drop: production ? ['console', 'debugger'] : [],
    plugins: [sharedModulesPlugin],
  };
}

module.exports = { panelsConfig, SHARED_MODULES, SHARED_REGISTRY_KEY };

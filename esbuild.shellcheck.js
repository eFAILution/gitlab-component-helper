/**
 * Build config for the lazily loaded ShellCheck bundle (`out/shellcheck.js`): the CI script extractor and its `yaml`
 * package. `src/shellcheckLoader.ts` requires it on the first lint, so none of it loads at activation. It imports no
 * stateful modules, so unlike `out/panels.js` it needs no shared-module registry.
 */

/**
 * @param {{ production?: boolean }} [options]
 * @returns {import('esbuild').BuildOptions}
 */
function shellcheckConfig({ production = false } = {}) {
  return {
    entryPoints: ['src/shellcheck/entry.ts'],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    outfile: 'out/shellcheck.js',
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    logLevel: 'silent',
    treeShaking: true,
    drop: production ? ['console', 'debugger'] : [],
    plugins: [],
  };
}

module.exports = { shellcheckConfig };

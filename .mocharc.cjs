'use strict';

const { execFileSync } = require('node:child_process');

/**
 * Mocha config for the unit-test suite.
 *
 * `tsx` (loaded via `require`) transparently handles TypeScript imports so tests can `require` or `import` `src/*.ts`
 * files directly without a separate emit step. The spec glob includes both `.ts` and `.js` so the suite can grow
 * either way.
 *
 * Reporter:
 *  - Locally → `spec` for readable terminal output.
 *  - In CI (`GITHUB_ACTIONS=true`) → Mocha's built-in `xunit` reporter, writing JUnit XML to `junit.xml`.
 *  - `MOCHA_REPORTER` env var overrides both, e.g. for debugging.
 */

// Git sets GIT_DIR and friends for hooks run from a worktree. Tests that make their own repos would then write to this
// one, so drop every variable git ties to a repo.
for (const name of execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' }).trim().split('\n')) {
  delete process.env[name];
}

const inCi = process.env.GITHUB_ACTIONS === 'true';
const override = process.env.MOCHA_REPORTER;

const reporter = override || (inCi ? 'xunit' : 'spec');

module.exports = {
  ui: 'tdd',
  timeout: 5000,
  reporter,
  'reporter-option': inCi && !override ? ['output=junit.xml'] : undefined,
  require: ['tsx/cjs'],
  extensions: ['ts', 'js'],
  spec: ['tests/unit/*.test.ts'],
};

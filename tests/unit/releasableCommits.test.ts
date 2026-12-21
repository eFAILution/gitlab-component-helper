// @mocha
/**
 * The beta release gate in scripts/ci (ADR-449): which commit messages earn a beta version bump.
 */

import * as assert from 'node:assert/strict';
import { isReleasable } from '../../scripts/ci/releasableCommits';

const commit = (subject: string, body = '') => ({ subject, body });

suite('releasableCommits.isReleasable', () => {
  for (const subject of [
    'feat: version hover',
    'feat(hover): version hover (#412)',
    'fix(cache): stale entries',
    'perf: faster scan',
    'revert: feat(hover): version hover',
    'chore(deps)!: drop Node 20',
    'refactor!: new provider API',
  ]) {
    test(`releases on '${subject}'`, () => assert.equal(isReleasable(commit(subject)), true));
  }

  for (const subject of [
    'chore(deps-dev): bump stylelint from 17.16.0 to 18.2.0 (#422)',
    'chore(ci): bump dorny/test-reporter from 3.2.0 to 3.3.1 (#437)',
    'chore(release): 0.25.4 [skip ci]',
    'ci(release): one Release workflow',
    'docs: fix typo in README',
    'test: cover the fix path',
    "Merge branch 'main' into beta",
    'feature: not a conventional type',
    'fix:missing space',
  ]) {
    test(`skips '${subject}'`, () => assert.equal(isReleasable(commit(subject)), false));
  }

  test('releases on a BREAKING CHANGE footer', () => {
    assert.equal(isReleasable(commit('chore: rename setting', 'BREAKING CHANGE: setting renamed')), true);
  });

  test('ignores a fix line inside a chore body', () => {
    assert.equal(isReleasable(commit('chore(deps): group bump', '* fix: something upstream\nfix: also upstream')), false);
  });
});

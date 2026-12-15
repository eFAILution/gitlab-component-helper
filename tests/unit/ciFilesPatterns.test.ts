// @mocha
/**
 * Selecting files by command-line patterns: files, directories, globs and `!` exclusions, relative to the root.
 */

import * as assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { createMcpWorkspace } from '../../src/mcp/adapters/workspace';
import { collectFiles, globBase } from '../../src/mcp/tools/ciFiles';

const FILES = [
  '.gitlab-ci.yml',
  'ci/build.gitlab-ci.yml',
  'ci/deploy.yml',
  'ci/old/legacy.yml',
  'templates/lint/template.yml',
  'templates/test/template.yml',
  'node_modules/pkg/.gitlab-ci.yml',
  'build/ci/generated.yml',
  'README.md',
];

suite('collectFiles', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'gch-patterns-')));
  for (const file of FILES) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), 'job:\n  script: echo\n');
  }
  const workspace = createMcpWorkspace([root]);
  const select = async (patterns: string[]) => {
    const result = await collectFiles(workspace, patterns);
    return { ...result, files: result.files.map((file) => relative(root, file).split(sep).join('/')).sort() };
  };

  suiteTeardown(() => rmSync(root, { recursive: true, force: true }));

  test('no patterns: every GitLab CI file, skipping dependency directories', async () => {
    const { files, unmatched } = await select([]);
    assert.deepEqual(files, ['.gitlab-ci.yml', 'ci/build.gitlab-ci.yml']);
    assert.deepEqual(unmatched, []);
  });

  test('a file is taken as given, whatever its name', async () => {
    assert.deepEqual((await select(['ci/deploy.yml'])).files, ['ci/deploy.yml']);
  });

  test('a directory is walked for GitLab CI files only', async () => {
    assert.deepEqual((await select(['ci'])).files, ['ci/build.gitlab-ci.yml']);
  });

  test('a glob takes every file it matches, at any depth with **', async () => {
    assert.deepEqual((await select(['ci/**/*.yml'])).files, ['ci/build.gitlab-ci.yml', 'ci/deploy.yml', 'ci/old/legacy.yml']);
    assert.deepEqual((await select(['templates/*/template.yml'])).files, ['templates/lint/template.yml', 'templates/test/template.yml']);
    assert.deepEqual((await select(['./ci/*.yml'])).files, ['ci/build.gitlab-ci.yml', 'ci/deploy.yml']);
  });

  test('a glob skips dependency and build directories it doesn\'t name', async () => {
    assert.deepEqual((await select(['**/.gitlab-ci.yml'])).files, ['.gitlab-ci.yml']);
    assert.ok(!(await select(['**/*.yml'])).files.includes('build/ci/generated.yml'));
  });

  test('a glob enters a skipped directory it names', async () => {
    assert.deepEqual((await select(['build/**/*.yml'])).files, ['build/ci/generated.yml']);
    assert.deepEqual((await select(['**/build/**/*.yml'])).files, ['build/ci/generated.yml']);
    assert.deepEqual((await select(['node_modules/*/.gitlab-ci.yml'])).files, ['node_modules/pkg/.gitlab-ci.yml']);
  });

  test('! excludes by glob or by directory', async () => {
    assert.deepEqual((await select(['ci/**/*.yml', '!ci/old/**'])).files, ['ci/build.gitlab-ci.yml', 'ci/deploy.yml']);
    assert.deepEqual((await select(['ci/**/*.yml', '!ci/old'])).files, ['ci/build.gitlab-ci.yml', 'ci/deploy.yml']);
    assert.deepEqual((await select(['!.gitlab-ci.yml'])).files, ['ci/build.gitlab-ci.yml']);
  });

  test('patterns that select nothing are reported', async () => {
    const result = await select(['missing.yml', 'nothing/**/*.yml', 'templates', '../outside.yml', '.gitlab-ci.yml']);
    assert.deepEqual(result.unmatched, ['missing.yml', 'nothing/**/*.yml', 'templates', '../outside.yml']);
    assert.deepEqual(result.files, ['.gitlab-ci.yml']);
  });

  test('absolute paths and globs work like relative ones', async () => {
    assert.deepEqual((await select([join(root, 'ci', 'deploy.yml')])).files, ['ci/deploy.yml']);
    assert.deepEqual((await select([`${root}/ci/**/*.yml`, `!${root}/ci/old`])).files, ['ci/build.gitlab-ci.yml', 'ci/deploy.yml']);
  });

  test('globBase is the part of a glob before its first glob segment', () => {
    assert.equal(globBase('/work/repo/ci/**/*.yml'), '/work/repo/ci');
    assert.equal(globBase('/work/repo/templates/*/template.yml'), '/work/repo/templates');
    assert.equal(globBase('/work/repo/a.yml'), '/work/repo/a.yml');
    assert.equal(globBase('/**/*.yml'), '/');
  });

  test('a file matched by two patterns is checked once', async () => {
    assert.deepEqual((await select(['ci/deploy.yml', 'ci/*.yml'])).files, ['ci/build.gitlab-ci.yml', 'ci/deploy.yml']);
  });
});

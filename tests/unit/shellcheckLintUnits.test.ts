// @mocha
/**
 * Running ShellCheck over lint units, with a fake binary that prints fixed `json1` output: arguments, findings in
 * source offsets, GitLab false-positive filtering, a missing binary, and a failing run.
 */

import * as assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lintUnits, ShellcheckNotFoundError, type ShellcheckRunSettings } from '../../src/core/shellcheck/lintUnits';
import { extractLintUnits } from '../../src/utils/shellScriptExtractor';

const YAML = 'variables:\n  deploy_target: staging\njob:\n  script:\n    - echo $deploy_target $missing_value\n';

/**
 * Builds the comment ShellCheck prints for a variable that is read but never assigned.
 *
 * @param name - Variable name.
 * @param column - 1-based column of its `$` on line 1.
 * @returns A ShellCheck `json1` SC2154 comment for the variable.
 */
function unassigned(name: string, column: number): Record<string, unknown> {
  return { line: 1, endLine: 1, column, endColumn: column + name.length + 1, level: 'warning', code: 2154, message: `${name} is referenced but not assigned.` };
}

suite('lintUnits', function () {
  if (process.platform === 'win32') return;
  const dir = mkdtempSync(join(tmpdir(), 'gch-shellcheck-'));
  const binary = join(dir, 'shellcheck');
  writeFileSync(binary, [
    '#!/bin/sh',
    'echo "$@" > "$(dirname "$0")/args.txt"',
    'cat > /dev/null',
    'if [ -f "$(dirname "$0")/fail" ]; then exit 3; fi',
    'cat "$(dirname "$0")/output.json"',
    'exit 1',
    '',
  ].join('\n'));
  chmodSync(binary, 0o755);
  const settings = (overrides: Partial<ShellcheckRunSettings> = {}): ShellcheckRunSettings => ({
    command: binary,
    options: { shell: 'sh', severity: 'style', exclude: ['SC2086'] },
    knownVariables: [],
    ...overrides,
  });
  const output = (comments: unknown[]) => writeFileSync(join(dir, 'output.json'), JSON.stringify({ comments }));

  setup(() => rmSync(join(dir, 'fail'), { force: true }));
  suiteTeardown(() => rmSync(dir, { recursive: true, force: true }));

  test('passes the settings as arguments and maps findings to source offsets', async () => {
    output([unassigned('missing_value', 21)]);
    const errors: unknown[] = [];
    const findings = await lintUnits(extractLintUnits(YAML), settings(), new AbortController().signal, (error) => errors.push(error));

    assert.equal(readFileSync(join(dir, 'args.txt'), 'utf8').trim(), '--format=json1 --shell=sh --severity=style --exclude=SC2086 -');
    assert.deepEqual(errors, []);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].code, 2154);
    assert.equal(YAML.slice(findings[0].start, findings[0].end), '$missing_value');
  });

  test('drops variables defined in the file or named in knownVariables', async () => {
    output([unassigned('deploy_target', 6), unassigned('missing_value', 21)]);
    const signal = new AbortController().signal;
    assert.equal((await lintUnits(extractLintUnits(YAML), settings(), signal, () => undefined)).length, 1);
    assert.equal((await lintUnits(extractLintUnits(YAML), settings({ knownVariables: ['missing_*'] }), signal, () => undefined)).length, 0);
  });

  test('a missing binary rejects with ShellcheckNotFoundError', async () => {
    await assert.rejects(
      lintUnits(extractLintUnits(YAML), settings({ command: join(dir, 'absent') }), new AbortController().signal, () => undefined),
      ShellcheckNotFoundError
    );
  });

  test('a run that fails without output is reported and skipped', async () => {
    writeFileSync(join(dir, 'fail'), '');
    const errors: unknown[] = [];
    const findings = await lintUnits(extractLintUnits(YAML), settings(), new AbortController().signal, (error) => errors.push(error));
    assert.deepEqual(findings, []);
    assert.equal(errors.length, 1);
  });
});

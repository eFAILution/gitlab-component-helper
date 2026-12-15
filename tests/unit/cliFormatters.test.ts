// @mocha
/**
 * The CLI's output formats: ESLint-style `stylish` text and the GitLab Code Quality report.
 */

import * as assert from 'node:assert/strict';
import { formatStylish } from '../../src/cli/formatters/stylish';
import { formatCodeQuality, toCodeQuality } from '../../src/cli/formatters/codeQuality';
import type { FileResult } from '../../src/cli/run';

const FILES: FileResult[] = [
  {
    path: '.gitlab-ci.yml',
    findings: [
      { code: 'missing-required-input', severity: 'error', message: "'deploy' needs input 'environment' (string).", line: 4, column: 7 },
      { code: 'SC2086', severity: 'warning', message: 'Double quote to prevent globbing and word splitting.', line: 12, column: 15 },
    ],
  },
  { path: 'clean.yml', findings: [] },
  {
    path: 'ci/build.yml',
    findings: [{ code: 'outdated-component-version', severity: 'information', message: '1.4.0 is available (pinned: 1.0.0).', line: 3, column: 40 }],
  },
];

suite('CLI formatters', () => {
  test('stylish: underlined paths, aligned rows, and a problem count; clean files are left out', () => {
    assert.equal(formatStylish(FILES, { color: false }), [
      '',
      '.gitlab-ci.yml',
      "   4:7   error    'deploy' needs input 'environment' (string).          missing-required-input",
      '  12:15  warning  Double quote to prevent globbing and word splitting.  SC2086',
      '',
      'ci/build.yml',
      '  3:40  info  1.4.0 is available (pinned: 1.0.0).  outdated-component-version',
      '',
      '✖ 3 problems (1 error, 1 warning, 1 info)',
      '',
    ].join('\n'));
  });

  test('stylish prints nothing when there are no findings', () => {
    assert.equal(formatStylish([{ path: 'clean.yml', findings: [] }], { color: false }), '');
  });

  test('stylish colours severities and dims positions and codes', () => {
    const output = formatStylish(FILES, { color: true });
    assert.ok(output.includes('\u001b[4m.gitlab-ci.yml\u001b[24m'));
    assert.ok(output.includes('\u001b[31merror\u001b[39m'));
    assert.ok(output.includes('\u001b[33mwarning\u001b[39m'));
    assert.ok(output.includes('\u001b[34minfo\u001b[39m'));
    assert.ok(output.includes('\u001b[2mSC2086\u001b[22m'));
    assert.ok(output.includes('\u001b[1m\u001b[31m✖ 3 problems'));
  });

  test('stylish summary is yellow without errors, and singular counts read naturally', () => {
    const output = formatStylish([FILES[2]], { color: true });
    assert.ok(output.includes('\u001b[1m\u001b[33m✖ 1 problem (0 errors, 0 warnings, 1 info)'));
  });

  test('Code Quality: one issue per finding with severity, check name and location', () => {
    const issues = toCodeQuality(FILES);
    assert.equal(issues.length, 3);
    assert.deepEqual({ ...issues[0], fingerprint: undefined }, {
      description: "'deploy' needs input 'environment' (string).",
      check_name: 'missing-required-input',
      fingerprint: undefined,
      severity: 'major',
      location: { path: '.gitlab-ci.yml', lines: { begin: 4 } },
    });
    assert.deepEqual(issues.map((issue) => issue.severity), ['major', 'minor', 'info']);
  });

  test('Code Quality fingerprints are stable across runs and unique per finding', () => {
    const first = toCodeQuality(FILES).map((issue) => issue.fingerprint);
    assert.deepEqual(toCodeQuality(FILES).map((issue) => issue.fingerprint), first);
    assert.equal(new Set(first).size, first.length);
    assert.ok(first.every((fingerprint) => /^[0-9a-f]{64}$/.test(fingerprint)));
  });

  test('Code Quality fingerprints survive a finding moving, and tell identical findings apart', () => {
    const finding = FILES[0].findings[1];
    const twice: FileResult = { path: 'job.yml', findings: [finding, { ...finding, line: 20 }] };
    const moved: FileResult = { path: 'job.yml', findings: [{ ...finding, line: 14, column: 3 }, { ...finding, line: 30 }] };
    const before = toCodeQuality([twice]).map((issue) => issue.fingerprint);
    assert.notEqual(before[0], before[1]);
    assert.deepEqual(toCodeQuality([moved]).map((issue) => issue.fingerprint), before);
  });

  test('stylish strips control characters from file paths', () => {
    const output = formatStylish([{ path: 'evil\u001b[2J‮.yml', findings: FILES[0].findings }], { color: false });
    assert.ok(output.includes('\nevil[2J.yml\n'));
  });

  test('Code Quality with no findings is an empty array', () => {
    assert.deepEqual(JSON.parse(formatCodeQuality([])), []);
  });
});

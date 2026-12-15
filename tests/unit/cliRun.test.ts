// @mocha
/**
 * The CLI's check run over a temporary repository, with fake component services in place of GitLab and a fake
 * ShellCheck: 1-based findings, script findings, notes, forced checks, and CI variables for component paths.
 */

import * as assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFixedRepoContext } from '../../src/adapters/node/fixedRepoContext';
import { createMcpWorkspace } from '../../src/mcp/adapters/workspace';
import type { ComponentServices } from '../../src/mcp/tools/getComponentSpec';
import type { ToolContext } from '../../src/mcp/tools/context';
import { UsageError, type CliCheck } from '../../src/cli/program';
import { runChecks, type RunInput } from '../../src/cli/run';
import { installFakeRuntime, restoreRuntime } from './support/fakeRuntime';

const CI_FILE = [
  'include:',
  '  - component: gitlab.example.com/group/project/deploy@1.0.0',
  '    inputs:',
  '      stgae: build',
  '  - component: $CI_SERVER_FQDN/$CI_PROJECT_PATH/deploy@1.0.0',
  '    inputs:',
  '      environment: production',
  '  - component: blocked.example/group/project/deploy@1.0.0',
  'job:',
  '  script:',
  '    - echo $missing_value',
  '',
].join('\n');

suite('CLI run', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'gch-cli-run-')));
  const file = join(root, '.gitlab-ci.yml');
  writeFileSync(file, CI_FILE);
  const fakeShellcheck = join(root, 'bin', 'shellcheck');
  mkdirSync(join(root, 'bin'));
  writeFileSync(fakeShellcheck, [
    '#!/bin/sh',
    'cat > /dev/null',
    `echo '{"comments":[{"line":1,"endLine":1,"column":6,"endColumn":20,"level":"warning","code":2154,"message":"missing_value is referenced but not assigned."}]}'`,
    'exit 1',
    '',
  ].join('\n'));
  chmodSync(fakeShellcheck, 0o755);

  const fetched: string[] = [];
  const services: ComponentServices = {
    fetchComponent: async (ref) => {
      fetched.push(`${ref.gitlabInstance}/${ref.sourcePath}`);
      return {
        name: 'deploy',
        description: 'Deploys',
        parameters: [
          { name: 'stage', description: '', required: false, type: 'string', default: 'deploy' },
          { name: 'environment', description: '', required: true, type: 'string' },
        ],
      };
    },
    fetchVersions: async () => ['1.0.0', '1.4.0'],
  };
  const noRepo = { remoteContext: async () => ({}), nonGitLabRemote: async () => null };
  const context: ToolContext = {
    workspace: createMcpWorkspace([root]),
    repoContext: createFixedRepoContext({ gitlabInstance: 'gitlab.example.com', projectPath: 'group/project' }, noRepo, () => true),
    isHostAllowed: (host) => host !== 'blocked.example',
    services,
  };
  const input = (checks: CliCheck[], overrides: Partial<RunInput> = {}): RunInput => ({
    context,
    root,
    files: [file],
    checks: new Set(checks),
    explicitChecks: false,
    shellcheck: { command: fakeShellcheck, options: { shell: 'sh', severity: 'style', exclude: [] }, knownVariables: [] },
    ...overrides,
  });

  setup(() => {
    fetched.length = 0;
  });
  teardown(() => restoreRuntime());
  suiteTeardown(() => rmSync(root, { recursive: true, force: true }));

  test('reports input, version and script findings with 1-based positions, in line order', async function () {
    if (process.platform === 'win32') this.skip();
    const result = await runChecks(input(['inputs', 'versions', 'local-includes', 'scripts']));

    assert.equal(result.filesChecked, 1);
    assert.equal(result.files[0].path, '.gitlab-ci.yml');
    assert.deepEqual(result.files[0].findings.map(({ code, line, column }) => `${line}:${column} ${code}`), [
      '2:1 missing-required-input',
      '2:56 outdated-component-version',
      '4:7 unknown-input',
      '5:56 outdated-component-version',
      '8:1 component-fetch-failed',
      '11:12 SC2154',
    ]);
    const script = result.files[0].findings[5];
    assert.equal(script.severity, 'warning');
    assert.equal(script.message, 'missing_value is referenced but not assigned.');
  });

  test('expands CI variables in component paths from the fixed repository context', async () => {
    const result = await runChecks(input(['inputs']));
    // Both references resolve to one URL, fetched once.
    assert.deepEqual(fetched, ['gitlab.example.com/group/project']);
    assert.ok(!result.files[0].findings.some((finding) => finding.code === 'unresolved-variables'));
  });

  test('notes hosts it was not allowed to contact', async () => {
    const result = await runChecks(input(['inputs']));
    assert.ok(result.notes.some((note) => note.includes('Not contacted: blocked.example')));
  });

  test('says a component on an untrusted host was not contacted, and keeps the generic message for other failures', async () => {
    const dir = join(root, 'hint');
    mkdirSync(dir);
    const hintFile = join(dir, '.gitlab-ci.yml');
    writeFileSync(hintFile, [
      'include:',
      '  - component: Blocked.Example/group/project/deploy@1.0.0',
      '  - component: gitlab.example.com/group/missing/deploy@1.0.0',
      '',
    ].join('\n'));
    const failing: ToolContext = {
      ...context,
      isHostAllowed: (host) => host !== 'blocked.example',
      services: { ...services, fetchComponent: async () => null },
    };
    const result = await runChecks(input(['inputs'], { context: failing, files: [hintFile] }));
    const [blocked, allowed] = result.files[0].findings;
    assert.equal(blocked.code, 'component-fetch-failed');
    assert.equal(
      blocked.message,
      "Not contacted: blocked.example isn't a trusted host. Allow it with --server-host, --trusted-hosts or a token for it.",
    );
    assert.equal(allowed.code, 'component-fetch-failed');
    assert.match(allowed.message, /^Unable to fetch component 'gitlab\.example\.com\/group\/missing\/deploy@1\.0\.0'\. Component may not exist/);
    assert.ok(result.notes.some((note) => note.includes('Not contacted: blocked.example')));
  });

  test('a missing ShellCheck is a note by default and a usage error when scripts is asked for', async () => {
    const missing = { command: join(root, 'absent'), options: { shell: 'sh' as const, severity: 'style' as const, exclude: [] }, knownVariables: [] };
    const result = await runChecks(input(['scripts'], { shellcheck: missing }));
    assert.deepEqual(result.files[0].findings, []);
    assert.ok(result.notes.some((note) => note.startsWith(`ShellCheck not found at '${missing.command}'; script checks skipped`)));

    await assert.rejects(runChecks(input(['scripts'], { shellcheck: missing, explicitChecks: true })), UsageError);
  });

  test("a ShellCheck that can't be run is a note by default and a usage error when scripts is asked for", async function () {
    if (process.platform === 'win32') this.skip();
    const command = join(root, 'bin', 'not-executable');
    writeFileSync(command, '#!/bin/sh\n');
    chmodSync(command, 0o644);
    const settings = { command, options: { shell: 'sh' as const, severity: 'style' as const, exclude: [] }, knownVariables: [] };
    const result = await runChecks(input(['scripts'], { shellcheck: settings }));
    assert.deepEqual(result.files[0].findings, []);
    assert.ok(result.notes.some((note) => note.startsWith(`ShellCheck at '${command}' can't be run (EACCES); script checks skipped`)));
    assert.ok(!result.notes.some((note) => note.startsWith('ShellCheck failed on a script block')));

    await assert.rejects(
      runChecks(input(['scripts'], { shellcheck: settings, explicitChecks: true })),
      (error) => error instanceof UsageError && error.message.includes("can't be run (EACCES)"),
    );
  });

  test('the fixed repository context answers only for the files it describes', async () => {
    const fallback = {
      remoteContext: async () => ({ gitlabInstance: 'other.example', projectPath: 'other/project' }),
      nonGitLabRemote: async () => null,
    };
    const fixed = createFixedRepoContext(
      { gitlabInstance: 'gitlab.example.com', projectPath: 'group/project', commitSha: 'abc123' },
      fallback,
      (candidate: string) => candidate.startsWith(root),
    );
    assert.deepEqual(await fixed.remoteContext(file), { gitlabInstance: 'gitlab.example.com', projectPath: 'group/project', commitSha: 'abc123' });
    assert.deepEqual(await fixed.remoteContext('/elsewhere/.gitlab-ci.yml'), { gitlabInstance: 'other.example', projectPath: 'other/project' });
    assert.equal(createFixedRepoContext({ gitlabInstance: 'gitlab.example.com' }, fallback, () => true), fallback);
  });

  test('a version check turned off in settings runs when versions is asked for', async () => {
    installFakeRuntime({ 'versionCheck.enabled': false });
    const skipped = await runChecks(input(['versions']));
    assert.deepEqual(skipped.files[0].findings, []);
    assert.ok(skipped.notes.some((note) => note.includes('version check is off')));

    const forced = await runChecks(input(['versions'], { explicitChecks: true }));
    assert.equal(forced.files[0].findings.length, 2);
  });

  test('only the requested checks report', async () => {
    const result = await runChecks(input(['local-includes']));
    assert.deepEqual(result.files[0].findings, []);
  });
});

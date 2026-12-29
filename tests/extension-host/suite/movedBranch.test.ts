import * as assert from 'assert';
import { EventEmitter } from 'events';
// The default import is the module object itself, so replacing `request` on it reaches the extension.
import https from 'https';
import * as path from 'path';
import { Readable } from 'stream';
import * as vscode from 'vscode';

const EXTENSION_ID = 'eFAILution.gitlab-component-helper';

// __dirname is <repo>/out-test/suite at runtime; fixtures live under tests/fixtures.
const FIXTURE = path.resolve(__dirname, '..', '..', 'tests', 'fixtures', 'moved-branch', '.gitlab-ci.yml');

const realRequest = https.request;
const realNow = Date.now;

/** Answers requests to `gitlab.test` from a project with one component on `main`; every other host stays real. */
function serveProject() {
  const project = { head: 'a'.repeat(40), inputs: ['stage'], headLookups: 0 };

  const respond = (url: string): [status: number, body: string] => {
    if (url.includes('/repository/branches/main')) {
      project.headLookups += 1;
      return [200, JSON.stringify({ name: 'main', commit: { id: project.head } })];
    }
    if (url.includes(`/repository/files/${encodeURIComponent('templates/deploy.yml')}/raw`)) {
      const inputs = project.inputs.map((name) => `    ${name}:\n      default: x\n`).join('');
      return [200, `spec:\n  inputs:\n${inputs}---\ndeploy:\n  script: echo\n`];
    }
    if (/\/projects\/group%2Fproj$/.test(url)) return [200, JSON.stringify({ id: 1, default_branch: 'main' })];
    if (/\/repository\/(tags|branches)\?/.test(url)) return [200, '[]'];
    return [404, '{}'];
  };

  const fakeRequest = (...args: unknown[]): unknown => {
    const [options, onResponse] = args as [https.RequestOptions, (res: unknown) => void];
    if (options?.hostname !== 'gitlab.test') return Reflect.apply(realRequest, https, args);
    return Object.assign(new EventEmitter(), {
      destroy: () => undefined,
      end: () => {
        const [statusCode, body] = respond(options.path ?? '');
        setImmediate(() => onResponse(Object.assign(Readable.from([body]), { statusCode, headers: {} })));
      },
    });
  };
  https.request = fakeRequest as typeof https.request;
  return project;
}

async function until<T>(what: string, read: () => Promise<T> | T, done: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let attempt = 0; attempt < 60 && !done(value); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    value = await read();
  }
  assert.ok(done(value), `${what}. Got: ${JSON.stringify(value)}`);
  return value;
}

// #165: hover, completion and validation kept serving the cached component after its branch had moved.
suite('A component on a branch that moves', () => {
  suiteSetup(async () => {
    const ext = vscode.extensions.getExtension(EXTENSION_ID);
    assert.ok(ext);
    if (!ext.isActive) await ext.activate();
  });

  teardown(() => {
    https.request = realRequest;
    Date.now = realNow;
  });

  test('completion, validation and hover all pick up the new inputs', async () => {
    const project = serveProject();
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(FIXTURE));
    const editor = await vscode.window.showTextDocument(doc);

    const lastLine = doc.getText().split('\n').findIndex((line) => line.trim().startsWith('region:'));
    await editor.edit((b) => b.insert(doc.lineAt(lastLine).range.end, '\n      '));
    const slot = new vscode.Position(lastLine + 1, 6);
    const includeLine = doc.getText().split('\n').findIndex((line) => line.includes('- component:'));

    const offered = async (): Promise<string[]> => {
      const list = await vscode.commands.executeCommand<vscode.CompletionList>(
        'vscode.executeCompletionItemProvider', doc.uri, slot);
      return (list?.items ?? []).map((item) => (typeof item.label === 'string' ? item.label : item.label.label));
    };
    const unknownInputs = (): string[] => vscode.languages.getDiagnostics(doc.uri)
      .filter((d) => d.code === 'unknown-input').map((d) => d.message);
    const hoverText = async (): Promise<string> => {
      const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
        'vscode.executeHoverProvider', doc.uri, new vscode.Position(includeLine, 20));
      return (hovers ?? []).flatMap((h) => h.contents).map((c) => (typeof c === 'string' ? c : c.value)).join('\n');
    };

    await until('region should be unknown before the branch moves', unknownInputs, (found) => found.some((m) => m.includes('region')));

    project.head = 'b'.repeat(40);
    project.inputs = ['stage', 'region', 'team'];
    Date.now = () => realNow() + 61_000; // past the one-minute wait between checks

    // The first answer is still the cached one; asking is what starts the check.
    await until('completion should offer the new input', offered, (labels) => labels.includes('team'));
    // Nobody touched the file, so this only clears when the moved branch reruns validation.
    await until('region should be known after the branch moved', unknownInputs, (found) => found.length === 0);
    await until('hover should list the new input', hoverText, (text) => text.includes('team'));
    assert.ok(project.headLookups > 0, 'the branch HEAD was never looked up');
  });
});

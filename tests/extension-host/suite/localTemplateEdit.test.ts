import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';

const EXTENSION_ID = 'eFAILution.gitlab-component-helper';

// __dirname is <repo>/out-test/suite at runtime; fixtures live under tests/fixtures.
const FIXTURE_DIR = path.resolve(__dirname, '..', '..', 'tests', 'fixtures', 'local-template-edit');
const FIXTURE = vscode.Uri.file(path.join(FIXTURE_DIR, '.gitlab-ci.yml'));
const TEMPLATE = vscode.Uri.file(path.join(FIXTURE_DIR, 'templates', 'deploy.yml'));

async function openInEditor(uri: vscode.Uri): Promise<vscode.TextEditor> {
  return vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), { preview: false });
}

function lineOf(doc: vscode.TextDocument, text: string): vscode.TextLine {
  const line = doc.getText().split('\n').findIndex((candidate) => candidate.includes(text));
  assert.ok(line >= 0, `fixture missing ${text}`);
  return doc.lineAt(line);
}

/** Our findings for the CI file, polled until `done` holds or five seconds pass. */
async function findings(done: (messages: string[]) => boolean): Promise<string[]> {
  let messages: string[] = [];
  for (let attempt = 0; attempt < 50; attempt++) {
    messages = vscode.languages.getDiagnostics(FIXTURE)
      .filter((d) => d.source === 'gitlab-component-helper').map((d) => `${String(d.code)}: ${d.message}`);
    if (done(messages)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return messages;
}

suite('Local include wiring', () => {
  suiteSetup(async () => {
    const ext = vscode.extensions.getExtension(EXTENSION_ID);
    assert.ok(ext);
    if (!ext.isActive) await ext.activate();
  });

  // Leaves both fixtures as they are on disk, for the next test and the next run.
  teardown(async () => {
    for (const uri of [TEMPLATE, FIXTURE]) {
      await openInEditor(uri);
      await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
    }
  });

  test('completion after a multi-line array input offers only the inputs not set yet', async () => {
    const editor = await openInEditor(FIXTURE);
    const cluster = lineOf(editor.document, 'cluster:');
    await editor.edit((b) => b.insert(cluster.range.end, '\n      '));

    const list = await vscode.commands.executeCommand<vscode.CompletionList>(
      'vscode.executeCompletionItemProvider', FIXTURE, new vscode.Position(cluster.lineNumber + 1, 6));
    const labels = (list?.items ?? []).map((item) => (typeof item.label === 'string' ? item.label : item.label.label));

    assert.ok(labels.includes('region'), `region isn't set and should be offered. Got: ${JSON.stringify(labels)}`);
    assert.ok(!labels.includes('environments') && !labels.includes('cluster'), `set inputs should be left out. Got: ${JSON.stringify(labels)}`);
  });

  test('validation reads unsaved changes to the template', async () => {
    const template = await openInEditor(TEMPLATE);
    const clusterKey = lineOf(template.document, 'cluster:');
    await template.edit((b) => b.replace(clusterKey.range, '    target:'));
    assert.ok(template.document.isDirty, 'the template should have unsaved changes');

    const editor = await openInEditor(FIXTURE);
    // Validation runs on edits to the include block, so change a value there.
    await editor.edit((b) => b.insert(lineOf(editor.document, 'cluster:').range.end, '-1'));

    const isUnknown = (message: string) => message.startsWith('unknown-input') && message.includes('cluster');
    const messages = await findings((all) => all.some(isUnknown));
    assert.ok(messages.some(isUnknown), `cluster is no longer an input of the unsaved template. Got: ${JSON.stringify(messages)}`);
  });
});

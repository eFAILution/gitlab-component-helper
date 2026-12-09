// TEMPORARY (#429): prints what local-include resolution sees on this VS Code build. Remove before merge.
import * as path from 'path';
import * as vscode from 'vscode';

const FIXTURE_DIR = path.resolve(__dirname, '..', '..', 'tests', 'fixtures', 'local-include');
const FIXTURE = path.join(FIXTURE_DIR, '.gitlab-ci.yml');
const LOCAL_PATH = 'local-include/templates/nx-test.yml';

function diag(label: string, value: unknown): void {
  console.error(`DIAG429 ${label}: ${typeof value === 'string' ? value : JSON.stringify(value)}`);
}

async function probe(label: string, uri: vscode.Uri): Promise<void> {
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    diag(`${label} stat`, { type: stat.type, size: stat.size, fsPath: uri.fsPath, scheme: uri.scheme });
    const bytes = await vscode.workspace.fs.readFile(uri);
    diag(`${label} read bytes`, bytes.byteLength);
  } catch (err) {
    diag(`${label} error`, `${uri.toString()} -> ${String(err)}`);
  }
}

suite('DIAG #429 local include resolution', () => {
  test('print resolver inputs', async () => {
    diag('vscode.version', vscode.version);
    diag('workspaceFolders', (vscode.workspace.workspaceFolders ?? []).map(f => f.uri.toString()));

    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(FIXTURE));
    diag('doc.uri', doc.uri.toString());
    diag('getWorkspaceFolder', vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.toString() ?? null);

    const gitExtension = vscode.extensions.getExtension('vscode.git');
    diag('git ext present/active', { present: !!gitExtension, active: gitExtension?.isActive ?? null });
    try {
      const exportsValue = gitExtension?.isActive ? gitExtension.exports : await gitExtension?.activate();
      const api = exportsValue?.getAPI?.(1);
      diag('git api state', api?.state ?? null);
      diag('git repositories', (api?.repositories ?? []).map((r: { rootUri: vscode.Uri }) => r.rootUri.toString()));
      const repo = api?.getRepository?.(doc.uri);
      diag('git getRepository(doc)', repo?.rootUri?.toString() ?? null);
      if (repo?.rootUri) {
        await probe('via git root', vscode.Uri.joinPath(repo.rootUri, ...LOCAL_PATH.split('/')));
      }
    } catch (err) {
      diag('git api error', String(err));
    }

    const folder = vscode.workspace.workspaceFolders?.[0];
    if (folder) {
      const viaFolder = vscode.Uri.joinPath(folder.uri, ...LOCAL_PATH.split('/'));
      await probe('via folder', viaFolder);
      await probe('via Uri.file(fsPath)', vscode.Uri.file(viaFolder.fsPath));
    }
  });
});

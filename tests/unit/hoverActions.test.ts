// @mocha
import * as assert from 'node:assert/strict';
import { buildVersionBumpEdit, parseHoverTarget } from '../../src/providers/hoverActions';

suite('parseHoverTarget', () => {
  test('accepts a document URI and a non-negative integer line', () => {
    assert.deepStrictEqual(parseHoverTarget('file:///a.yml', 3), { documentUri: 'file:///a.yml', line: 3 });
  });

  test('rejects anything else', () => {
    for (const [uri, line] of [[undefined, 1], ['', 1], ['file:///a', -1], ['file:///a', 1.5], ['file:///a', '1']] as const) {
      assert.strictEqual(parseHoverTarget(uri, line), null, `${String(uri)}/${String(line)}`);
    }
  });
});

suite('buildVersionBumpEdit', () => {
  test('replaces only the pinned ref', () => {
    const text = '  - component: gitlab.com/g/p/deploy@1.2.0';
    const edit = buildVersionBumpEdit(text, 7, '1.3.0');
    assert.ok(edit);
    assert.strictEqual(edit.line, 7);
    assert.strictEqual(text.slice(edit.startCol, edit.endCol), '1.2.0');
    assert.strictEqual(edit.newText, '1.3.0');
  });

  test('handles a quoted value', () => {
    const text = '- component: "gitlab.com/g/p/deploy@1.2.0"';
    const edit = buildVersionBumpEdit(text, 0, '2.0.0');
    assert.ok(edit);
    assert.strictEqual(text.slice(edit.startCol, edit.endCol), '1.2.0');
  });

  test('no edit for floating refs, no ref, a non-newer target, or a non-component line', () => {
    assert.strictEqual(buildVersionBumpEdit('- component: gitlab.com/g/p/c@main', 0, '1.0.0'), null);
    assert.strictEqual(buildVersionBumpEdit('- component: gitlab.com/g/p/c', 0, '1.0.0'), null);
    assert.strictEqual(buildVersionBumpEdit('- component: gitlab.com/g/p/c@2.0.0', 0, '1.0.0'), null);
    assert.strictEqual(buildVersionBumpEdit('- local: x.yml', 0, '1.0.0'), null);
  });
});

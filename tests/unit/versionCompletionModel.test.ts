// @mocha
import * as assert from 'node:assert/strict';
import { buildVersionItemModels, versionsInUse } from '../../src/providers/versionCompletionModel';
import { orderRefsNewestFirst } from '../../src/core/semverSort';

const REFS = ['main', '1.9.0', '2.10.0', '2.2.0', '~latest', '2.3.0', 'feature/x', '2.3.0'];

suite('orderRefsNewestFirst', () => {
  test('sorts semver numerically newest first and keeps other refs in order, without duplicates', () => {
    assert.deepStrictEqual(orderRefsNewestFirst(REFS), {
      semver: ['2.10.0', '2.3.0', '2.2.0', '1.9.0'],
      other: ['main', '~latest', 'feature/x'],
    });
  });
});

suite('buildVersionItemModels', () => {
  const base = { versions: REFS, partial: '', preferred: '2.2.0', inFile: new Set<string>() };

  test('orders semver newest first then branches, with no cap', () => {
    const many = Array.from({ length: 30 }, (_, i) => `1.0.${i}`);
    const models = buildVersionItemModels({ ...base, versions: [...many, 'main'] });
    assert.strictEqual(models.length, 31);
    assert.strictEqual(models[0].label, '1.0.29');
    assert.strictEqual(models[30].label, 'main');
    const sorted = [...models].sort((a, b) => a.sortText.localeCompare(b.sortText));
    assert.deepStrictEqual(sorted.map(m => m.label), models.map(m => m.label));
  });

  test('labels latest stable, in this file and branch', () => {
    const models = buildVersionItemModels({ ...base, inFile: new Set(['2.2.0', 'main']) });
    const byLabel = Object.fromEntries(models.map(m => [m.label, m.description]));
    assert.strictEqual(byLabel['2.10.0'], 'latest stable');
    assert.strictEqual(byLabel['2.3.0'], undefined);
    assert.strictEqual(byLabel['2.2.0'], 'in this file');
    assert.strictEqual(byLabel['main'], 'in this file · branch');
    assert.strictEqual(byLabel['feature/x'], 'branch');
    assert.strictEqual(byLabel['~latest'], 'always newest');
  });

  test('tags are Constant-like and branches Reference-like by kind', () => {
    const kinds = Object.fromEntries(buildVersionItemModels(base).map(m => [m.label, m.kind]));
    assert.strictEqual(kinds['2.3.0'], 'tag');
    assert.strictEqual(kinds['main'], 'branch');
  });

  test('typing filters case-insensitively and preselects the preferred ref only', () => {
    const models = buildVersionItemModels({ ...base, partial: '2.' });
    assert.deepStrictEqual(models.map(m => m.label), ['2.10.0', '2.3.0', '2.2.0']);
    assert.deepStrictEqual(models.filter(m => m.preselect).map(m => m.label), ['2.2.0']);
  });

  test('has no filler wording', () => {
    for (const model of buildVersionItemModels(base)) {
      assert.ok(!/Version|Use version/.test(model.description ?? ''), model.label);
    }
  });
});

suite('versionsInUse', () => {
  const text = [
    'include:',
    '  - component: gitlab.com/g/p/deploy@1.0.0',
    '  - component: gitlab.com/g/p/deploy@1.2.0',
    '  - component: gitlab.com/g/p/other@9.9.9',
    '  - component: gitlab.com/g/p/deploy@',
  ].join('\n');

  test('collects refs of the same component from other lines', () => {
    assert.deepStrictEqual([...versionsInUse(text, 'gitlab.com/g/p/deploy', 4)].sort(), ['1.0.0', '1.2.0']);
  });

  test('ignores the line being completed', () => {
    assert.deepStrictEqual([...versionsInUse(text, 'gitlab.com/g/p/deploy', 1)], ['1.2.0']);
  });
});

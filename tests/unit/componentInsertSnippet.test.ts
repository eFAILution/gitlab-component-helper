// @mocha
import * as assert from 'node:assert/strict';
import {
  buildComponentInsertSnippet,
  escapeSnippetText,
  includeItemHasInputs,
} from '../../src/providers/componentInsertSnippet';

const URL_REF = 'gitlab.com/g/p/deploy@1.0.0';

function snippetFor(lines: string[], lineIndex: number, requiredInputs = ['env', 'region'], textAfterCursor = '') {
  return buildComponentInsertSnippet({ lines, lineIndex, componentUrl: URL_REF, requiredInputs, textAfterCursor });
}

suite('buildComponentInsertSnippet', () => {
  test('dash item: inputs sit under the component key, 2 columns in from the line indent', () => {
    const lines = ['include:', '  - component: '];
    assert.strictEqual(
      snippetFor(lines, 1),
      `${URL_REF}\n  inputs:\n    env: \${1}\n    region: \${2}$0`,
    );
  });

  test('bare component key (not first in its item): inputs line up with the key', () => {
    const lines = ['include:', '  - rules:', '      - if: x', '    component: '];
    assert.strictEqual(snippetFor(lines, 3), `${URL_REF}\ninputs:\n  env: \${1}\n  region: \${2}$0`);
  });

  test('expanding the snippet against the line indent lands inputs at the key column', () => {
    const lines = ['include:', '  - component: '];
    const snippet = snippetFor(lines, 1) ?? '';
    const [, inputsLine] = snippet.split('\n');
    const leading = lines[1].length - lines[1].trimStart().length;
    const keyColumn = lines[1].indexOf('component:');
    assert.strictEqual(leading + (inputsLine.length - inputsLine.trimStart().length), keyColumn);
  });

  test('plain insert when there are no required inputs', () => {
    assert.strictEqual(snippetFor(['  - component: '], 0, []), undefined);
  });

  test('plain insert when inputs already follow the component', () => {
    const lines = ['  - component: x', '    inputs:', '      a: 1'];
    assert.strictEqual(snippetFor(lines, 0), undefined);
  });

  test('plain insert when inputs precede the component in the same item', () => {
    const lines = ['  - inputs:', '      a: 1', '    component: x'];
    assert.strictEqual(snippetFor(lines, 2), undefined);
  });

  test('inputs belonging to a neighbouring item do not block the snippet', () => {
    const lines = [
      '  - component: a',
      '    inputs:',
      '      x: 1',
      '  - component: ',
      '  - component: b',
      '    inputs:',
      '      y: 1',
    ];
    assert.ok(snippetFor(lines, 3));
  });

  test('plain insert when text follows the cursor, or the line is not a block component key', () => {
    assert.strictEqual(snippetFor(['  - component: x'], 0, ['a'], '" # note'), undefined);
    assert.strictEqual(snippetFor(['  - local: x'], 0), undefined);
    assert.strictEqual(snippetFor(['  - {component: x}'], 0), undefined);
  });

  test('escapes snippet syntax in the reference and input names', () => {
    const snippet = buildComponentInsertSnippet({
      lines: ['component: '],
      lineIndex: 0,
      componentUrl: '$CI_SERVER_FQDN/g/p/c@1',
      requiredInputs: ['a}b'],
      textAfterCursor: '',
    });
    assert.ok(snippet?.startsWith('\\$CI_SERVER_FQDN/g/p/c@1\n'), String(snippet));
    assert.ok(snippet?.includes('a\\}b: ${1}'), String(snippet));
    assert.strictEqual(escapeSnippetText('a\\b$c}d'), 'a\\\\b\\$c\\}d');
  });
});

suite('includeItemHasInputs', () => {
  test('stops at the next item', () => {
    const lines = ['  - component: a', '  - component: b', '    inputs:'];
    assert.strictEqual(includeItemHasInputs(lines, 0, 4, true), false);
  });
});

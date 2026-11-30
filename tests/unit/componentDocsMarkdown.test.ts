// @mocha
import * as assert from 'node:assert/strict';
import {
  buildComponentDocsMarkdown,
  buildInputLine,
  buildInputListMarkdown,
} from '../../src/providers/componentDocsMarkdown';

suite('buildInputLine', () => {
  test('required input marks it next to the type and shows no default', () => {
    assert.strictEqual(
      buildInputLine({ name: 'env', description: 'Target', required: true, type: 'string', default: 'x' }),
      '- **env** *string, required* · Target',
    );
  });

  test('optional input with a default shows it', () => {
    assert.strictEqual(
      buildInputLine({ name: 'debug', description: 'Debug mode', required: false, type: 'boolean', default: false }),
      '- **debug** *boolean* = `false` · Debug mode',
    );
  });

  test('optional input without a default shows only name and type; empty type is string', () => {
    assert.strictEqual(
      buildInputLine({ name: 'opt', description: '', required: false, type: '' }),
      '- **opt** *string*',
    );
  });

  test('multi-line descriptions stay on one line and backticks in defaults cannot break the span', () => {
    const line = buildInputLine({ name: 'a', description: 'one\n  two', required: false, type: 'string', default: 'x`y' });
    assert.strictEqual(line, "- **a** *string* = `x'y` · one two");
  });

  test('array defaults render as a list', () => {
    const line = buildInputLine({ name: 'a', description: '', required: false, type: 'array', default: ['x', 'y'] });
    assert.ok(line.includes('= `[x, y]`'), line);
  });

  test('an empty default shows as "" instead of an empty code span', () => {
    const line = buildInputLine({ name: 'extra_args', description: '', required: false, type: 'string', default: '' });
    assert.strictEqual(line, '- **extra\\_args** *string* = `""`');
  });

  test('markdown characters in a name or type are escaped so they cannot change the formatting', () => {
    const line = buildInputLine({ name: 'a*b_c', description: '', required: true, type: '[x](y)' });
    assert.strictEqual(line, '- **a\\*b\\_c** *\\[x\\](y), required*');
  });
});

suite('buildComponentDocsMarkdown', () => {
  const params = [{ name: 'a', description: 'A', required: true, type: 'string' }];

  test('joins description and inputs with a blank line so they render as separate blocks', () => {
    assert.strictEqual(
      buildComponentDocsMarkdown({ description: 'Does things', parameters: params }),
      'Does things\n\n- **a** *string, required* · A',
    );
  });

  test('skips empty parts', () => {
    assert.strictEqual(buildComponentDocsMarkdown({ description: 'Only text' }), 'Only text');
    assert.strictEqual(buildComponentDocsMarkdown({ parameters: params }), '- **a** *string, required* · A');
    assert.strictEqual(buildComponentDocsMarkdown({}), '');
    assert.strictEqual(buildInputListMarkdown([]), '');
  });
});

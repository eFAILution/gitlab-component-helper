// @mocha
import * as assert from 'node:assert/strict';
import { includeBlockSignature } from '../../src/core/validation/includeBlockSignature';

const BASE = ['stages: [test]', 'include:', '  - component: gitlab.com/g/p/deploy@1.0.0', '    inputs:', '      env: x', 'job:', '  script: echo hi'];

suite('includeBlockSignature', () => {
  test('ignores edits below the include block', () => {
    const edited = [...BASE.slice(0, 6), '  script: echo changed', '  only: main'];
    assert.equal(includeBlockSignature(edited), includeBlockSignature(BASE));
  });

  test('changes when the include block changes', () => {
    const edited = [...BASE];
    edited[4] = '      env: y';
    assert.notEqual(includeBlockSignature(edited), includeBlockSignature(BASE));
  });

  test('changes when the block moves, because findings are anchored by line', () => {
    assert.notEqual(includeBlockSignature(['# note', ...BASE]), includeBlockSignature(BASE));
  });

  test('keeps a list item at column 0 inside the block', () => {
    const lines = ['include:', '- component: gitlab.com/g/p/a@1.0.0', '- component: gitlab.com/g/p/b@1.0.0', 'job:', '  script: x'];
    const edited = [...lines];
    edited[2] = '- component: gitlab.com/g/p/b@2.0.0';
    assert.notEqual(includeBlockSignature(edited), includeBlockSignature(lines));
  });

  test('never skips when the file has no include block', () => {
    assert.notEqual(includeBlockSignature(['a: 1']), includeBlockSignature(['a: 2']));
  });

  test('never skips when YAML anchors or merge keys sit outside the block', () => {
    const withAnchor = [...BASE, '.defaults: &defaults', '  a: 1'];
    const edited = [...withAnchor];
    edited[8] = '  a: 2';
    assert.notEqual(includeBlockSignature(edited), includeBlockSignature(withAnchor));
  });
});

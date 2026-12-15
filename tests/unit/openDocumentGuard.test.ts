// @mocha
import * as assert from 'node:assert/strict';
import { isOpenDocumentUri, isKnownVersion, isLineInRange } from '../../src/providers/hoverActions';

suite('hover command guards', () => {
  test('a document counts as open only when its URI string matches', () => {
    const open = ['file:///a/.gitlab-ci.yml'];
    assert.equal(isOpenDocumentUri('file:///a/.gitlab-ci.yml', open), true);
    assert.equal(isOpenDocumentUri('file:///etc/passwd', open), false);
  });

  test('a version must be one of the cached versions', () => {
    assert.equal(isKnownVersion('2.0.0', ['1.0.0', '2.0.0']), true);
    assert.equal(isKnownVersion('9.9.9', ['1.0.0', '2.0.0']), false);
    assert.equal(isKnownVersion('2.0.0', undefined), false);
  });

  test('the line must be inside the document', () => {
    assert.equal(isLineInRange(0, 3), true);
    assert.equal(isLineInRange(3, 3), false);
    assert.equal(isLineInRange(-1, 3), false);
  });
});

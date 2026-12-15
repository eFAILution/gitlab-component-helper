// @mocha
import * as assert from 'node:assert/strict';
import { closestInput, editDistance, rankInputs } from '../../src/core/validation/closestInputs';

suite('closestInputs', () => {
  test('editDistance is case-insensitive Levenshtein', () => {
    assert.equal(editDistance('replica', 'replicas'), 1);
    assert.equal(editDistance('Env', 'env'), 0);
    assert.equal(editDistance('kitten', 'sitting'), 3);
    assert.equal(editDistance('', 'abc'), 3);
  });

  test('rankInputs orders by distance and keeps declared order for ties', () => {
    assert.deepStrictEqual(rankInputs('replica', ['image', 'region', 'replicas', 'name']), [
      'replicas',
      'region',
      'image',
      'name',
    ]);
    assert.deepStrictEqual(rankInputs('xx', ['ab', 'cd']), ['ab', 'cd']);
  });

  test('closestInput returns one clear match', () => {
    assert.equal(closestInput('replica', ['image', 'replicas', 'name']), 'replicas');
    assert.equal(closestInput('enviroment', ['environment', 'image']), 'environment');
  });

  test('closestInput returns undefined when nothing is close enough', () => {
    assert.equal(closestInput('replica', ['image', 'name']), undefined);
  });

  test('closestInput returns undefined when two inputs tie for closest', () => {
    assert.equal(closestInput('stag', ['stage', 'stags']), undefined);
  });

  test('closestInput returns undefined with no candidates', () => {
    assert.equal(closestInput('replica', []), undefined);
  });
});

// @mocha
/**
 * The catalog's word search: query parsing, ranking, and paging.
 */

import * as assert from 'node:assert/strict';
import type { CatalogEntry } from '../../src/mcp/catalogDiscovery';
import { MAX_PAGE_SIZE, pageOf, parseSearchQuery, searchCatalog } from '../../src/mcp/catalogSearch';

function entry(name: string, extra: Partial<CatalogEntry> = {}): CatalogEntry {
  return {
    name,
    description: '',
    inputNames: [],
    source: 'Shared',
    sourcePath: 'group/proj',
    gitlabInstance: 'gitlab.com',
    ...extra,
  };
}

const names = (entries: Array<{ entry: CatalogEntry }>) => entries.map((hit) => hit.entry.name);

suite('MCP catalog search', () => {
  test('parseSearchQuery lower-cases, splits on spaces and commas, drops duplicates, and keeps 10 terms', () => {
    assert.deepStrictEqual(parseSearchQuery('Docker, BUILD  docker,,sast'), ['docker', 'build', 'sast']);
    assert.deepStrictEqual(parseSearchQuery('  '), []);
    const many = Array.from({ length: 15 }, (_, index) => `w${index}`).join(' ');
    assert.equal(parseSearchQuery(many).length, 10);
  });

  test('no terms returns every entry in catalog order', () => {
    const entries = [entry('b'), entry('a')];
    const hits = searchCatalog(entries, []);
    assert.deepStrictEqual(names(hits), ['b', 'a']);
    assert.deepStrictEqual(hits[0].matchedTerms, []);
  });

  test('any term may match and more matched terms rank first', () => {
    const entries = [
      entry('docker', { description: 'x' }),
      entry('build-image', { description: 'uses docker' }),
      entry('unrelated'),
    ];
    const hits = searchCatalog(entries, ['docker', 'build']);
    assert.deepStrictEqual(names(hits), ['build-image', 'docker']);
    assert.deepStrictEqual(hits[0].matchedTerms, ['docker', 'build']);
    assert.deepStrictEqual(hits[1].matchedTerms, ['docker']);
  });

  test('exact name beats name substring, then path, then description', () => {
    const entries = [
      entry('d', { description: 'scan', sourcePath: 'a/b' }),
      entry('c', { sourcePath: 'scan/x' }),
      entry('my-scan-job'),
      entry('scan'),
    ];
    assert.deepStrictEqual(names(searchCatalog(entries, ['scan'])), ['scan', 'my-scan-job', 'c', 'd']);
  });

  test('ties break on component key and no match gives an empty list', () => {
    const entries = [entry('zeta', { description: 'sast' }), entry('alpha', { description: 'sast' })];
    assert.deepStrictEqual(names(searchCatalog(entries, ['sast'])), ['alpha', 'zeta']);
    assert.deepStrictEqual(searchCatalog(entries, ['nothing']), []);
  });

  test('pageOf clamps limit to 1..50 and offset to 0, and sets nextOffset only when more remain', () => {
    const items = Array.from({ length: 120 }, (_, index) => index);
    assert.equal(pageOf(items, 0, 500).page.length, MAX_PAGE_SIZE);
    assert.equal(pageOf(items, 0, 0).page.length, 1);
    assert.deepStrictEqual(pageOf(items, -5, 2), { page: [0, 1], nextOffset: 2 });
    assert.deepStrictEqual(pageOf(items, 118, 5), { page: [118, 119] });
    assert.deepStrictEqual(pageOf(items, 500, 5), { page: [] });
  });
});

// @mocha
/**
 * Tests the Component Browser's search: term parsing, match ranges for highlighting, and which components survive a query.
 */

import * as assert from 'node:assert/strict';
import type { BrowserSource } from '../../src/providers/componentBrowserMessages';
import { findMatchRanges, matchesFields, parseQuery, searchTree, splitByRanges } from '../../src/webview/ui/browser/search';
import { plainText } from '../../src/webview/ui/common/text';

const component = (name: string, description = '') => ({
  name, description, sourcePath: 'g/p', gitlabInstance: 'gitlab.com', defaultVersion: '1.0.0', availableVersions: ['1.0.0'],
});

const SOURCES: BrowserSource[] = [{
  source: 'Main',
  isExpanded: false,
  projects: [
    { name: 'build', path: 'platform/build', gitlabInstance: 'gitlab.com', isExpanded: false,
      components: [component('docker-build', 'Builds an image'), component('lint', 'Runs the linter')] },
    { name: 'deploy', path: 'platform/deploy', gitlabInstance: 'gitlab.com', isExpanded: false,
      components: [component('helm', 'Deploys a chart')] },
  ],
}];

suite('parseQuery', () => {
  test('lower-cases, splits on whitespace and drops duplicates and blanks', () => {
    assert.deepEqual(parseQuery('  Docker  BUILD docker '), ['docker', 'build']);
    assert.deepEqual(parseQuery('   '), []);
  });
});

suite('findMatchRanges', () => {
  test('finds every occurrence, ignoring case', () => {
    assert.deepEqual(findMatchRanges('Docker docker', ['docker']), [{ start: 0, end: 6 }, { start: 7, end: 13 }]);
  });

  test('merges overlapping and touching hits from different terms', () => {
    assert.deepEqual(findMatchRanges('abcdef', ['abc', 'bcd', 'ef']), [{ start: 0, end: 6 }]);
    assert.deepEqual(findMatchRanges('abcd', ['ab', 'cd']), [{ start: 0, end: 4 }]);
  });

  test('returns nothing for no terms or no hit', () => {
    assert.deepEqual(findMatchRanges('abc', []), []);
    assert.deepEqual(findMatchRanges('abc', ['x']), []);
  });
});

suite('splitByRanges', () => {
  test('cuts text into plain and matched segments that rebuild the original', () => {
    const text = 'a-docker-b';
    const segments = splitByRanges(text, findMatchRanges(text, ['docker']));
    assert.deepEqual(segments, [
      { text: 'a-', match: false }, { text: 'docker', match: true }, { text: '-b', match: false },
    ]);
    assert.equal(segments.map(segment => segment.text).join(''), text);
  });

  test('returns one plain segment when nothing matched, even for empty text', () => {
    assert.deepEqual(splitByRanges('abc', []), [{ text: 'abc', match: false }]);
    assert.deepEqual(splitByRanges('', []), [{ text: '', match: false }]);
  });

  test('keeps markup characters as plain text for the renderer to escape', () => {
    const hostile = '<b>x</b>';
    assert.equal(splitByRanges(hostile, findMatchRanges(hostile, ['b'])).map(s => s.text).join(''), hostile);
  });
});

suite('matchesFields', () => {
  const fields = { name: 'docker-build', description: 'Builds an image', path: 'platform/build' };

  test('needs every term to appear somewhere in name, description or path', () => {
    assert.equal(matchesFields(fields, ['docker', 'image']), true);
    assert.equal(matchesFields(fields, ['docker', 'zzz']), false);
  });

  test('matches the project path', () => {
    assert.equal(matchesFields(fields, ['platform']), true);
  });

  test('a blank query matches everything', () => {
    assert.equal(matchesFields(fields, []), true);
  });
});

suite('searchTree', () => {
  test('counts matches against the whole catalog', () => {
    const result = searchTree(SOURCES, 'build');
    // `docker-build` by name and `lint` by its project path `platform/build`; `helm` is in `platform/deploy`.
    assert.equal(result.matched, 2);
    assert.equal(result.total, 3);
  });

  test('lists the groups that hold a match so they can be opened', () => {
    const result = searchTree(SOURCES, 'helm');
    assert.equal(result.matched, 1);
    assert.equal(result.groups.size, 2, 'the source and the deploy project');
  });

  test('matches descriptions, ignoring Markdown', () => {
    assert.equal(searchTree([{ ...SOURCES[0], projects: [{ ...SOURCES[0].projects[0], components: [component('x', '**Bold** `code`')] }] }], 'bold code').matched, 1);
  });

  test('a query with no hit matches nothing', () => {
    const result = searchTree(SOURCES, 'nothing-here');
    assert.equal(result.matched, 0);
    assert.equal(result.groups.size, 0);
  });
});

suite('plainText', () => {
  test('keeps link labels and drops code, bold and italic markers', () => {
    assert.equal(plainText('See [the docs](https://x.y) for `code` and **bold** and *it*'), 'See the docs for code and bold and it');
  });

  test('collapses whitespace to one line', () => {
    assert.equal(plainText('a\n\n  b\tc'), 'a b c');
  });
});

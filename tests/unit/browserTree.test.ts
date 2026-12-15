// @mocha
/**
 * Tests the Component Browser's visible-row list and keyboard navigation: the ARIA tree pattern over a flat row list.
 */

import * as assert from 'node:assert/strict';
import type { BrowserSource, FailedSource } from '../../src/providers/componentBrowserMessages';
import { searchTree } from '../../src/webview/ui/browser/search';
import {
  componentKey, failureKey, navigate, projectKey, sourceKey, visibleRows,
} from '../../src/webview/ui/browser/treeRows';
import { handleTreeKey } from '../../src/webview/ui/browser/treeKeys';
import { menuTarget } from '../../src/webview/ui/common/menuNav';

const component = (name: string) => ({
  name, description: '', sourcePath: 'g/p', gitlabInstance: 'gitlab.com', defaultVersion: '1.0.0', availableVersions: ['1.0.0'],
});

const SOURCE: BrowserSource = {
  source: 'Main',
  isExpanded: true,
  projects: [
    { name: 'one', path: 'g/one', gitlabInstance: 'gitlab.com', isExpanded: true, components: [component('a'), component('b')] },
    { name: 'two', path: 'g/two', gitlabInstance: 'gitlab.com', isExpanded: false, components: [component('c')] },
  ],
};
const [ONE, TWO] = SOURCE.projects;
const S = sourceKey(SOURCE);
const P1 = projectKey(SOURCE, ONE);
const P2 = projectKey(SOURCE, TWO);
const A = componentKey(SOURCE, ONE, ONE.components[0]);
const B = componentKey(SOURCE, ONE, ONE.components[1]);
const FAILED: FailedSource = { source: 'Broken', summary: 'no', raw: 'no', isAuth: false };

suite('visibleRows', () => {
  test('lists rows depth-first, skipping the contents of a collapsed group', () => {
    const rows = visibleRows([], [SOURCE], { expanded: new Set([S, P1]) });
    assert.deepEqual(rows.map(row => row.key), [S, P1, A, B, P2]);
    assert.deepEqual(rows.map(row => row.level), [0, 1, 2, 2, 1]);
  });

  test('puts failed sources first, as leaf rows', () => {
    const rows = visibleRows([FAILED], [SOURCE], { expanded: new Set() });
    assert.equal(rows[0].key, failureKey(FAILED));
    assert.equal(rows[0].expandable, false);
  });

  test('while searching, only matching components and the groups holding them remain', () => {
    const search = searchTree([SOURCE], 'c');
    const rows = visibleRows([], [SOURCE], { expanded: new Set([S, P1, P2]), search });
    assert.deepEqual(rows.map(row => row.key), [S, P2, componentKey(SOURCE, TWO, TWO.components[0])]);
  });

  test('records each row\'s parent', () => {
    const rows = visibleRows([], [SOURCE], { expanded: new Set([S, P1]) });
    assert.equal(rows.find(row => row.key === A)?.parentKey, P1);
    assert.equal(rows.find(row => row.key === S)?.parentKey, null);
  });
});

suite('navigate', () => {
  const rows = visibleRows([], [SOURCE], { expanded: new Set([S, P1]) });

  test('Down and Up move one row and stop at the ends', () => {
    assert.equal(navigate(rows, S, 'ArrowDown')?.focusKey, P1);
    assert.equal(navigate(rows, S, 'ArrowUp')?.focusKey, S);
    assert.equal(navigate(rows, P2, 'ArrowDown')?.focusKey, P2);
  });

  test('Home and End jump to the first and last row', () => {
    assert.equal(navigate(rows, A, 'Home')?.focusKey, S);
    assert.equal(navigate(rows, A, 'End')?.focusKey, P2);
  });

  test('Right opens a closed group, then steps into it', () => {
    assert.deepEqual(navigate(rows, P2, 'ArrowRight'), { focusKey: P2, toggle: { key: P2, expand: true } });
    assert.equal(navigate(rows, P1, 'ArrowRight')?.focusKey, A);
  });

  test('Right does nothing on a component', () => {
    assert.equal(navigate(rows, A, 'ArrowRight'), null);
  });

  test('Left closes an open group, then steps out to the parent', () => {
    assert.deepEqual(navigate(rows, P1, 'ArrowLeft'), { focusKey: P1, toggle: { key: P1, expand: false } });
    assert.equal(navigate(rows, A, 'ArrowLeft')?.focusKey, P1);
    assert.equal(navigate(rows, P2, 'ArrowLeft')?.focusKey, S);
  });

  test('Left on a top-level closed row does nothing', () => {
    const closed = visibleRows([], [SOURCE], { expanded: new Set() });
    assert.equal(navigate(closed, S, 'ArrowLeft'), null);
  });

  test('does nothing with no rows', () => {
    assert.equal(navigate([], null, 'ArrowDown'), null);
  });
});

suite('handleTreeKey', () => {
  const rows = visibleRows([], [SOURCE], { expanded: new Set([S, P1]) });

  test('Enter inserts a component and toggles a group', () => {
    assert.deepEqual(handleTreeKey('Enter', rows, A, true), { insert: true });
    assert.deepEqual(handleTreeKey('Enter', rows, P1, false), { activate: true });
  });

  test('Space opens details for a component and toggles a group', () => {
    assert.deepEqual(handleTreeKey(' ', rows, A, true), { details: true });
    assert.deepEqual(handleTreeKey(' ', rows, S, false), { activate: true });
  });

  test('V opens the version picker on a component only', () => {
    assert.deepEqual(handleTreeKey('v', rows, A, true), { versionMenu: true });
    assert.deepEqual(handleTreeKey('V', rows, A, true), { versionMenu: true });
    assert.equal(handleTreeKey('v', rows, P1, false), null);
  });

  test('arrows route through navigation', () => {
    assert.equal(handleTreeKey('ArrowDown', rows, A, true)?.focusKey, B);
  });

  test('ignores other keys', () => {
    assert.equal(handleTreeKey('x', rows, A, true), null);
  });
});

suite('menuTarget', () => {
  test('wraps the arrows around the ends', () => {
    assert.equal(menuTarget(3, 2, 'ArrowDown'), 0);
    assert.equal(menuTarget(3, 0, 'ArrowUp'), 2);
    assert.equal(menuTarget(3, -1, 'ArrowUp'), 2);
  });

  test('Home and End go to the ends, other keys nowhere', () => {
    assert.equal(menuTarget(3, 1, 'Home'), 0);
    assert.equal(menuTarget(3, 1, 'End'), 2);
    assert.equal(menuTarget(3, 1, 'a'), null);
    assert.equal(menuTarget(0, 0, 'ArrowDown'), null);
  });
});

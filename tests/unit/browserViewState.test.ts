// @mocha
/**
 * Tests what the Component Browser remembers across a refresh or a hidden tab: persisted state, the open groups, and
 * how a search opens and restores them. Also the version bookkeeping the rows rely on.
 */

import * as assert from 'node:assert/strict';
import type { BrowserComponent, BrowserSource } from '../../src/providers/componentBrowserMessages';
import { projectKey, sourceKey } from '../../src/webview/ui/browser/treeRows';
import {
  EMPTY_VIEW_STATE, expansionForSearch, initialExpanded, readViewState, restoreExpansion, toggleGroup,
} from '../../src/webview/ui/browser/viewState';
import {
  effectiveVersion, needingVersions, versionKey, versionLabel, versionsOf, type VersionInfo,
} from '../../src/webview/ui/browser/versions';

const SOURCE: BrowserSource = {
  source: 'Main',
  isExpanded: true,
  projects: [{ name: 'p', path: 'g/p', gitlabInstance: 'gitlab.com', isExpanded: false, components: [] }],
};

suite('readViewState', () => {
  test('round-trips a state it wrote', () => {
    const state = {
      query: 'docker', expanded: ['a'], expandedBeforeSearch: ['b'], selectedKey: 'k', focusedKey: 'f', scrollTop: 120,
    };
    assert.deepEqual(readViewState(JSON.parse(JSON.stringify(state))), state);
  });

  test('falls back to empty for anything that is not a state', () => {
    assert.deepEqual(readViewState(undefined), EMPTY_VIEW_STATE);
    assert.deepEqual(readViewState('nope'), EMPTY_VIEW_STATE);
  });

  test('keeps valid fields and drops invalid ones', () => {
    const state = readViewState({ query: 5, expanded: ['a', 7], selectedKey: 'k', scrollTop: -3 });
    assert.equal(state.query, '');
    assert.equal(state.expanded, null);
    assert.equal(state.selectedKey, 'k');
    assert.equal(state.scrollTop, 0);
  });
});

suite('initialExpanded', () => {
  test('uses the host\'s expanded flags on a first visit', () => {
    assert.deepEqual([...initialExpanded(EMPTY_VIEW_STATE, [SOURCE])], [sourceKey(SOURCE)]);
  });

  test('uses what the user left open once they have chosen, even if empty', () => {
    assert.deepEqual([...initialExpanded({ ...EMPTY_VIEW_STATE, expanded: [] }, [SOURCE])], []);
    assert.deepEqual([...initialExpanded({ ...EMPTY_VIEW_STATE, expanded: ['x'] }, [SOURCE])], ['x']);
  });
});

suite('toggleGroup', () => {
  const base = { expanded: new Set(['a']), beforeSearch: null };

  test('flips a group, leaving the original untouched', () => {
    const closed = toggleGroup(base, 'a');
    assert.equal(closed.expanded.has('a'), false);
    assert.equal(base.expanded.has('a'), true);
    assert.equal(toggleGroup(base, 'b').expanded.has('b'), true);
  });

  test('sets a group explicitly', () => {
    assert.equal(toggleGroup(base, 'a', true).expanded.has('a'), true);
    assert.equal(toggleGroup(base, 'a', false).expanded.has('a'), false);
  });
});

suite('expansionForSearch', () => {
  const start = { expanded: new Set(['a']), beforeSearch: null };

  test('starting a search snapshots the open groups and opens the ones with matches', () => {
    const during = expansionForSearch(start, true, new Set(['b', 'c']));
    assert.deepEqual([...during.expanded].sort(), ['a', 'b', 'c']);
    assert.deepEqual([...(during.beforeSearch ?? [])], ['a']);
  });

  test('narrowing the search keeps the original snapshot', () => {
    const first = expansionForSearch(start, true, new Set(['b']));
    const second = expansionForSearch(first, true, new Set(['c']));
    assert.deepEqual([...(second.beforeSearch ?? [])], ['a']);
    assert.deepEqual([...second.expanded].sort(), ['a', 'b', 'c']);
  });

  test('clearing the search restores the groups as they were', () => {
    const during = expansionForSearch(start, true, new Set(['b']));
    const after = expansionForSearch(during, false, new Set());
    assert.deepEqual([...after.expanded], ['a']);
    assert.equal(after.beforeSearch, null);
  });

  test('clearing with nothing saved changes nothing', () => {
    assert.equal(expansionForSearch(start, false, new Set()), start);
  });
});

suite('restoreExpansion', () => {
  test('brings back the pre-search snapshot saved with the state', () => {
    const restored = restoreExpansion({ ...EMPTY_VIEW_STATE, expanded: ['a', 'b'], expandedBeforeSearch: ['a'] }, [SOURCE]);
    assert.deepEqual([...restored.expanded], ['a', 'b']);
    assert.deepEqual([...(restored.beforeSearch ?? [])], ['a']);
  });
});

const COMPONENT: BrowserComponent = {
  name: 'build', description: '', sourcePath: 'g/p', gitlabInstance: 'gitlab.com',
  defaultVersion: '2.0.0', availableVersions: ['2.0.0', '1.0.0'],
};
const LOADED: VersionInfo = { status: 'loaded', versions: ['3.0.0', '2.0.0'], defaultVersion: '3.0.0' };

suite('versions', () => {
  test('a fetched list replaces the one that came with the tree', () => {
    assert.deepEqual(versionsOf(COMPONENT, LOADED), ['3.0.0', '2.0.0']);
    assert.deepEqual(versionsOf(COMPONENT, { ...LOADED, status: 'loading' }), ['2.0.0', '1.0.0']);
  });

  test('picks the user\'s choice, else the default, else the first known', () => {
    assert.equal(effectiveVersion(COMPONENT, undefined, '1.0.0'), '1.0.0');
    assert.equal(effectiveVersion(COMPONENT, undefined, undefined), '2.0.0');
    assert.equal(effectiveVersion(COMPONENT, LOADED, undefined), '3.0.0');
    assert.equal(effectiveVersion({ ...COMPONENT, defaultVersion: '' }, undefined, undefined), '2.0.0');
    assert.equal(effectiveVersion({ ...COMPONENT, defaultVersion: '', availableVersions: [] }, undefined, undefined), '');
  });

  test('ignores a choice that is no longer in the list', () => {
    assert.equal(effectiveVersion(COMPONENT, undefined, '9.9.9'), '2.0.0');
  });

  test('strips the component prefix from monorepo tags only', () => {
    assert.equal(versionLabel({ ...COMPONENT, tagPattern: '{name}-{version}' }, 'build-1.2.3'), '1.2.3');
    assert.equal(versionLabel(COMPONENT, 'v1.2.3'), 'v1.2.3');
  });

  test('asks for versions only of components that arrived without any', () => {
    const empty = { ...COMPONENT, name: 'empty', availableVersions: [] };
    assert.deepEqual(needingVersions([COMPONENT, empty]).map(c => c.name), ['empty']);
  });

  test('keys a component by instance, project and name', () => {
    assert.notEqual(versionKey(COMPONENT), versionKey({ ...COMPONENT, sourcePath: 'other' }));
  });
});

suite('row keys', () => {
  test('differ between a source, a project and a component of the same name', () => {
    assert.notEqual(sourceKey(SOURCE), projectKey(SOURCE, SOURCE.projects[0]));
  });
});

// @mocha
/**
 * Renders the Component Browser's components to HTML and checks what a reader and a screen reader get: ARIA tree roles,
 * roving tabindex, match highlighting, and that publisher-controlled text stays text.
 */

import * as assert from 'node:assert/strict';
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import type { BrowserSource, FailedSource } from '../../src/providers/componentBrowserMessages';
import { Tree, type TreeProps } from '../../src/webview/ui/browser/Tree';
import { Toolbar } from '../../src/webview/ui/browser/Toolbar';
import { searchTree } from '../../src/webview/ui/browser/search';
import { componentKey, projectKey, sourceKey, visibleRows } from '../../src/webview/ui/browser/treeRows';
import { versionKey } from '../../src/webview/ui/browser/versions';
import { Highlight } from '../../src/webview/ui/common/Highlight';
import { Icon } from '../../src/webview/views/icons';

const HOSTILE = `x"'><img src=x onerror=alert(1)><script>alert(2)</script>`;

const SOURCE: BrowserSource = {
  source: HOSTILE,
  isExpanded: true,
  projects: [{
    name: 'proj', path: 'group/proj', gitlabInstance: 'gitlab.com', isExpanded: true,
    components: [
      { name: 'docker-build', description: `Builds **images** ${HOSTILE}`, sourcePath: 'group/proj',
        gitlabInstance: 'gitlab.com', defaultVersion: '1.0.0', availableVersions: ['1.0.0', '0.9.0'] },
      { name: HOSTILE, description: '', sourcePath: 'group/proj', gitlabInstance: 'gitlab.com',
        defaultVersion: '', availableVersions: [] },
    ],
  }],
};
const PROJECT = SOURCE.projects[0];
const [DOCKER, ODD] = PROJECT.components;
const FAILED: FailedSource = { source: 'Broken', summary: 'GitLab rejected the access token.', raw: HOSTILE, isAuth: true };

const noop = () => undefined;
const actions = {
  insert: noop, details: noop, pick: noop, setDefault: noop, alwaysLatest: noop, retryVersions: noop,
  openMenu: noop, closeMenu: noop,
};

function renderTree(over: Partial<TreeProps> = {}, query = ''): string {
  const search = query ? searchTree([SOURCE], query) : null;
  const expanded = new Set([sourceKey(SOURCE), projectKey(SOURCE, PROJECT)]);
  const rows = visibleRows([FAILED], [SOURCE], { expanded, search: search ?? undefined });
  return renderToString(h(Tree, {
    sources: [SOURCE], failures: [FAILED], rows, terms: query ? [query] : [], search, focusedKey: sourceKey(SOURCE),
    selectedKey: null, menuKey: null, infos: new Map(), chosen: new Map(), actions, onActivate: noop,
    onFixFailure: noop, ...over,
  }));
}

suite('Tree rendering', () => {
  test('uses ARIA tree roles with one tab stop', () => {
    const html = renderTree();
    assert.match(html, /role="tree"/);
    assert.equal((html.match(/role="treeitem"/g) ?? []).length, 5, 'failure, source, project and two components');
    assert.equal((html.match(/role="group"/g) ?? []).length, 2);
    assert.equal((html.match(/tabindex="0"/g) ?? []).length, 1);
  });

  test('marks groups expanded and the selection selected', () => {
    const html = renderTree({ selectedKey: componentKey(SOURCE, PROJECT, DOCKER) });
    assert.equal((html.match(/aria-expanded="true"/g) ?? []).length, 2);
    assert.equal((html.match(/aria-selected="true"/g) ?? []).length, 1);
  });

  test('keeps publisher text inert', () => {
    const html = renderTree();
    assert.doesNotMatch(html, /<img/i);
    assert.doesNotMatch(html, /<script/i);
    assert.match(html, /&lt;img src=x onerror=alert\(1\)>/);
  });

  test('draws matches in <mark> elements', () => {
    const html = renderTree({}, 'docker');
    assert.match(html, /<mark>docker<\/mark>-build/);
  });

  test('a failed source offers its fix and keeps its raw message out of the markup until asked', () => {
    const html = renderTree();
    assert.match(html, /Update token/);
    assert.doesNotMatch(html, /failure-raw/);
  });

  test('shows a spinner pill while versions load, and a retry after a failure', () => {
    const loading = new Map([[versionKey(DOCKER), { status: 'loading' as const, versions: [], defaultVersion: '' }]]);
    assert.match(renderTree({ infos: loading }), /Loading versions/);
    const failed = new Map([[versionKey(DOCKER), { status: 'error' as const, versions: [], defaultVersion: '' }]]);
    assert.match(renderTree({ infos: failed }), /pill-error/);
  });

  test('disables Insert and Details until a version is known', () => {
    const html = renderTree();
    assert.equal(ODD.availableVersions.length, 0);
    assert.equal((html.match(/ disabled>/g) ?? []).length, 2, 'Insert and Details of the component with no versions');
  });

  test('every icon-only button has a label', () => {
    for (const button of renderTree().match(/<button[^>]*>(?:<svg.*?<\/svg>)<\/button>/g) ?? []) {
      assert.match(button, /aria-label=/, button);
    }
  });
});

suite('Toolbar rendering', () => {
  const props = {
    query: '', counts: null, onQuery: noop, onRefresh: noop, onUpdateCache: noop, onResetCache: noop,
    onOpenSettings: noop, onFocusTree: noop, searchRef: { current: null },
  };

  test('shows "N of M" only while searching', () => {
    assert.doesNotMatch(renderToString(h(Toolbar, props)), /search-count/);
    assert.match(renderToString(h(Toolbar, { ...props, query: 'x', counts: { matched: 2, total: 9 } })), /2 of 9/);
  });

  test('has labelled Refresh and More buttons and no emoji', () => {
    const html = renderToString(h(Toolbar, props));
    assert.match(html, /aria-label="Refresh components"/);
    assert.match(html, /aria-haspopup="menu"/);
    assert.doesNotMatch(html, /\p{Extended_Pictographic}/u);
  });
});

suite('Highlight', () => {
  test('wraps matches and escapes everything else', () => {
    assert.equal(renderToString(h(Highlight, { text: 'a<b>c', terms: ['b'] })), 'a&lt;<mark>b</mark>>c');
  });

  test('shows the text unmarked without terms', () => {
    assert.equal(renderToString(h(Highlight, { text: 'abc', terms: [] })), 'abc');
  });
});

suite('Icon', () => {
  test('draws with the current text colour and hides from assistive tech', () => {
    const html = renderToString(h(Icon, { name: 'package' }));
    assert.match(html, /stroke="currentColor"/);
    assert.match(html, /aria-hidden="true"/);
    assert.doesNotMatch(html, /#[0-9a-f]{3,6}|rgb\(/i);
  });
});

suite('Partial failure row', () => {
  const partial = (over: Partial<FailedSource> = {}): FailedSource =>
    ({ source: 'Grp', summary: '3 of 12 projects could not be read: HTTP 429', raw: 'HTTP 429', isAuth: false, partial: true, ...over });

  test('says components may be missing instead of that the source failed', () => {
    const html = renderTree({ failures: [partial()] });
    assert.match(html, /aria-label="Grp may be incomplete: 3 of 12 projects could not be read: HTTP 429"/);
    assert.match(html, /Some components may be missing or out of date/);
    assert.doesNotMatch(html, /failed to load/);
  });

  test('keeps the fix and details buttons, and Update token for an auth error', () => {
    const html = renderTree({ failures: [partial({ isAuth: true, summary: 'GitLab rejected the access token.' })] });
    assert.match(html, /Update token/);
    assert.match(html, /Details/);
    assert.match(html, /GitLab rejected the access token\./);
    assert.match(html, /Some components may be missing or out of date/);
  });

  test('keeps the old wording for a source that loaded nothing', () => {
    assert.match(renderTree(), /aria-label="Broken failed to load: GitLab rejected the access token\."/);
  });
});

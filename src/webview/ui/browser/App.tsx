import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type {
  BrowserComponent, BrowserHostMessage, BrowserPayload, BrowserSource, FailedSource,
} from '../../../providers/componentBrowserMessages';
import { Icon } from '../../views/icons';
import { useDebounced } from '../common/useDebounced';
import type { HostApi } from '../hostApi';
import type { ComponentActions } from './ComponentRow';
import { parseQuery, searchTree } from './search';
import { EmptyState, FatalState, LoadingState, NoMatchesState, NoSourcesState } from './States';
import { Toolbar } from './Toolbar';
import { Tree } from './Tree';
import { componentKey, failureKey, projectKey, sourceKey, visibleRows } from './treeRows';
import { handleTreeKey } from './treeKeys';
import { useVersionLoader } from './useVersionLoader';
import { needingVersions, versionKey, effectiveVersion } from './versions';
import {
  expansionForSearch, readViewState, restoreExpansion, toggleGroup, type Expansion, type ViewState,
} from './viewState';

/** How long the search box must hold still before the tree filters, so typing stays smooth on a big catalog. */
const SEARCH_DEBOUNCE_MS = 80;
const SCROLL_SAVE_DELAY_MS = 150;
const NO_GROUPS: ReadonlySet<string> = new Set();

/** Identity the host needs to act on a component at a version. */
const target = (component: BrowserComponent, version: string) => ({
  name: component.name, sourcePath: component.sourcePath, gitlabInstance: component.gitlabInstance, version,
});

/** The components of every open project, which are the ones whose versions should be loaded. */
function componentsInOpenProjects(sources: readonly BrowserSource[], expansion: Expansion): BrowserComponent[] {
  return sources
    .filter(source => expansion.expanded.has(sourceKey(source)))
    .flatMap(source => source.projects
      .filter(project => expansion.expanded.has(projectKey(source, project)))
      .flatMap(project => needingVersions(project.components)));
}

/**
 * The Component Browser. The host sends data as messages and never replaces the document, so this holds what the user
 * was doing (search text, open groups, selection, scroll) across a refresh, and keeps it with `setState` for when the
 * panel is hidden and shown again.
 *
 * @param props.host The webview's channel to the extension host.
 * @returns          The app's element tree.
 */
export function App({ host }: { host: HostApi }) {
  const restored = useRef<ViewState>(readViewState(host.getState())).current;
  const [payload, setPayload] = useState<BrowserPayload | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [queryText, setQueryText] = useState(restored.query);
  const query = useDebounced(queryText, SEARCH_DEBOUNCE_MS);
  const [expansion, setExpansion] = useState<Expansion | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(restored.focusedKey);
  const [selectedKey, setSelectedKey] = useState<string | null>(restored.selectedKey);
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const [chosen, setChosen] = useState<ReadonlyMap<string, string>>(new Map());
  const loader = useVersionLoader(host);
  const scrollRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const focusPending = useRef(false);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const sources: readonly BrowserSource[] = payload?.kind === 'ready' ? payload.sources : [];
  const failures: readonly FailedSource[] = payload?.kind === 'ready' ? payload.failures : [];
  const terms = useMemo(() => parseQuery(query), [query]);
  const search = useMemo(() => (terms.length > 0 ? searchTree(sources, query) : null), [sources, query, terms]);
  const rows = useMemo(
    () => visibleRows(failures, sources, { expanded: expansion?.expanded ?? NO_GROUPS, search: search ?? undefined }),
    [failures, sources, expansion, search],
  );
  const components = useMemo(() => new Map(sources.flatMap(source => source.projects.flatMap(
    project => project.components.map((component): [string, BrowserComponent] => [componentKey(source, project, component), component]),
  ))), [sources]);
  const rovingKey = rows.some(row => row.key === focusedKey) ? focusedKey : rows[0]?.key ?? null;

  const persist = useCallback(() => {
    const state: ViewState = {
      query: queryText,
      expanded: expansion ? [...expansion.expanded] : restored.expanded,
      expandedBeforeSearch: expansion?.beforeSearch ? [...expansion.beforeSearch] : null,
      selectedKey,
      focusedKey,
      scrollTop: scrollRef.current?.scrollTop ?? restored.scrollTop,
    };
    host.setState(state);
  }, [host, queryText, expansion, selectedKey, focusedKey, restored]);
  useEffect(persist, [persist]);

  useEffect(() => {
    const onMessage = (event: MessageEvent<BrowserHostMessage>) => {
      const message = event.data;
      switch (message?.command) {
        case 'setData':
          loader.reset();
          setPayload(message.payload);
          setLoading(null);
          setError(null);
          if (message.payload.kind === 'ready') {
            const incoming = message.payload.sources;
            setExpansion(current => current ?? restoreExpansion(restored, incoming));
          }
          break;
        case 'showLoading':
          setLoading(message.message);
          setError(null);
          break;
        case 'showError':
          setLoading(null);
          setError(message.message);
          break;
        default:
          loader.handle(message);
      }
    };
    window.addEventListener('message', onMessage);
    // Only now can a reply be received, so ask for the data: on first mount, and again when a hidden panel comes back.
    host.postMessage({ command: 'ready' });
    return () => window.removeEventListener('message', onMessage);
  }, [host, loader.reset, loader.handle, restored]);

  // Opening a search expands the groups holding matches; clearing it puts the groups back as they were.
  useEffect(() => {
    setExpansion(current => current && expansionForSearch(current, terms.length > 0, search?.groups ?? NO_GROUPS));
  }, [terms, search]);

  // Versions load as soon as a project is open, instead of waiting for a click per component.
  useEffect(() => {
    if (expansion) {
      loader.request(componentsInOpenProjects(sources, expansion));
    }
  }, [sources, expansion, loader.request]);

  useLayoutEffect(() => {
    if (payload?.kind === 'ready' && scrollRef.current) {
      scrollRef.current.scrollTop = restored.scrollTop;
    }
  }, [payload?.kind === 'ready']);

  useLayoutEffect(() => {
    if (!focusPending.current || !focusedKey) {
      return;
    }
    focusPending.current = false;
    [...(treeRef.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])]
      .find(item => item.dataset.key === focusedKey)?.focus();
  }, [focusedKey, rows]);

  const moveFocus = (key: string) => {
    focusPending.current = true;
    setFocusedKey(key);
  };
  const activate = (key: string) => {
    setFocusedKey(key);
    setSelectedKey(key);
    if (rows.find(row => row.key === key)?.expandable) {
      setExpansion(current => current && toggleGroup(current, key));
    }
  };
  const post = (message: object) => host.postMessage(message);
  const refresh = () => post({ command: 'refreshComponents' });
  const fixFailure = (failed: FailedSource) => post({ command: failed.isAuth ? 'updateToken' : 'refreshComponents' });

  const actions: ComponentActions = {
    insert: (component, version) => post({ command: 'insertComponent', component: target(component, version) }),
    details: (component, version) => post({ command: 'viewComponentDetails', component: target(component, version) }),
    pick: (component, version) => setChosen(previous => new Map(previous).set(versionKey(component), version)),
    setDefault: (component, version) => post({
      command: 'setDefaultVersion', componentName: component.name, version,
      sourcePath: component.sourcePath, gitlabInstance: component.gitlabInstance,
    }),
    alwaysLatest: component => post({
      command: 'setAlwaysUseLatest', componentName: component.name,
      sourcePath: component.sourcePath, gitlabInstance: component.gitlabInstance,
    }),
    retryVersions: loader.retry,
    openMenu: setMenuKey,
    closeMenu: restoreFocus => {
      if (restoreFocus && menuKey) {
        moveFocus(menuKey);
      }
      setMenuKey(null);
    },
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const item = event.target instanceof Element ? event.target.closest<HTMLElement>('[role="treeitem"]') : null;
    if (!item || event.target !== item || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    const key = item.dataset.key ?? '';
    const component = components.get(key);
    const effect = handleTreeKey(event.key, rows, key, component !== undefined);
    if (!effect) {
      return;
    }
    event.preventDefault();
    if (effect.focusKey) {
      moveFocus(effect.focusKey);
    }
    if (effect.toggle) {
      const { key: groupKey, expand } = effect.toggle;
      setExpansion(current => current && toggleGroup(current, groupKey, expand));
    }
    if (!component) {
      if (effect.activate) {
        const failed = failures.find(candidate => failureKey(candidate) === key);
        if (failed) {
          fixFailure(failed);
        } else {
          activate(key);
        }
      }
      return;
    }
    const version = effectiveVersion(component, loader.infos.get(versionKey(component)), chosen.get(versionKey(component)));
    if (effect.insert && version) {
      actions.insert(component, version);
    } else if (effect.details && version) {
      actions.details(component, version);
    } else if (effect.versionMenu) {
      setMenuKey(key);
    }
  };

  const onScroll = () => {
    clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(persist, SCROLL_SAVE_DELAY_MS);
  };

  return (
    <div class="app">
      {payload?.kind === 'ready' && (
        <Toolbar
          query={queryText}
          counts={search ? { matched: search.matched, total: search.total } : null}
          onQuery={setQueryText}
          onRefresh={refresh}
          onUpdateCache={() => post({ command: 'updateCache' })}
          onResetCache={() => post({ command: 'resetCache' })}
          onOpenSettings={() => post({ command: 'openSettings' })}
          onFocusTree={() => treeRef.current?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus()}
          searchRef={searchRef}
        />
      )}
      {loading !== null && (
        <div class="progress" role="progressbar" aria-label={loading} aria-busy="true">
          <div class="progress-bar" />
          <span class="progress-text">{loading}</span>
        </div>
      )}
      {error !== null && (
        <div class="inline-error" role="alert">
          <Icon name="error" />
          <span class="inline-error-text">{error}</span>
          <button type="button" class="icon-button" aria-label="Dismiss" title="Dismiss" onClick={() => setError(null)}>
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
      <div class="scroll" ref={scrollRef} onScroll={onScroll}>
        {payload === null && <LoadingState />}
        {payload?.kind === 'noSources' && <NoSourcesState onOpenSettings={() => post({ command: 'openSettings' })} />}
        {payload?.kind === 'fatal' && (
          <FatalState
            message={payload.message}
            authSummary={payload.authSummary}
            onUpdateToken={() => post({ command: 'updateToken' })}
            onRetry={refresh}
            onOpenSettings={() => post({ command: 'openSettings' })}
          />
        )}
        {payload?.kind === 'ready' && sources.length === 0 && failures.length === 0 && <EmptyState onRefresh={refresh} />}
        {search?.matched === 0 && <NoMatchesState query={queryText.trim()} onClear={() => setQueryText('')} />}
        {payload?.kind === 'ready' && rows.length > 0 && (
          <div ref={treeRef} onKeyDown={onKeyDown}>
            <Tree
              sources={sources}
              failures={failures}
              rows={rows}
              terms={terms}
              search={search}
              focusedKey={rovingKey}
              selectedKey={selectedKey}
              menuKey={menuKey}
              infos={loader.infos}
              chosen={chosen}
              actions={actions}
              onActivate={activate}
              onFixFailure={fixFailure}
            />
          </div>
        )}
      </div>
    </div>
  );
}

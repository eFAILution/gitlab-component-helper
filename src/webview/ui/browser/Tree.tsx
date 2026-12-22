import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { BrowserSource, FailedSource } from '../../../providers/componentBrowserMessages';
import { Icon } from '../../views/icons';
import { Highlight } from '../common/Highlight';
import { ComponentRow, type ComponentActions } from './ComponentRow';
import type { SearchResult } from './search';
import { componentKey, failureKey, projectKey, sourceKey, type TreeRow } from './treeRows';
import { versionKey, type VersionInfo } from './versions';

export interface TreeProps {
  sources: readonly BrowserSource[];
  failures: readonly FailedSource[];
  rows: readonly TreeRow[];
  terms: readonly string[];
  search: SearchResult | null;
  focusedKey: string | null;
  selectedKey: string | null;
  menuKey: string | null;
  infos: ReadonlyMap<string, VersionInfo>;
  chosen: ReadonlyMap<string, string>;
  actions: ComponentActions;
  onActivate: (key: string) => void;
  onFixFailure: (failed: FailedSource) => void;
}

/** Counts shown beside a group's name: matches while searching, otherwise everything it holds. */
function countLabel(total: number, matched: number | undefined): string {
  return matched === undefined ? `${total}` : `${matched} of ${total}`;
}

function GroupRow(props: {
  rowKey: string;
  level: 0 | 1;
  expanded: boolean;
  selected: boolean;
  focused: boolean;
  onActivate: (key: string) => void;
  children: ComponentChildren;
  label: ComponentChildren;
}) {
  const { rowKey, level, expanded, selected, focused, onActivate, children, label } = props;
  return (
    <div
      class="treeitem"
      role="treeitem"
      aria-level={level + 1}
      aria-expanded={expanded}
      aria-selected={selected}
      data-key={rowKey}
      tabIndex={focused ? 0 : -1}
    >
      <div class={`row level-${level}`} onClick={() => onActivate(rowKey)}>
        <span class="row-icon"><Icon name={expanded ? 'chevronDown' : 'chevronRight'} /></span>
        {label}
      </div>
      {expanded && <div role="group">{children}</div>}
    </div>
  );
}

/**
 * A source that failed to load, or may be incomplete: what happened in a few words, a link to fix it, and the raw
 * message on request.
 */
function FailureRow(props: {
  failed: FailedSource;
  selected: boolean;
  focused: boolean;
  onActivate: (key: string) => void;
  onFix: (failed: FailedSource) => void;
}) {
  const { failed, selected, focused, onActivate, onFix } = props;
  const [showRaw, setShowRaw] = useState(false);
  const key = failureKey(failed);
  return (
    <div
      class="treeitem"
      role="treeitem"
      aria-level={1}
      aria-selected={selected}
      aria-label={failed.partial
        ? `${failed.source} may be incomplete: ${failed.summary}`
        : `${failed.source} failed to load: ${failed.summary}`}
      data-key={key}
      tabIndex={focused ? 0 : -1}
    >
      <div class="row level-0 row-failure" onClick={() => onActivate(key)}>
        <span class="row-icon row-icon-warning"><Icon name="warning" /></span>
        <span class="row-name">{failed.source}</span>
        <span class="row-description row-description-warning" title={failed.raw}>
          {failed.partial ? `Some components may be missing or out of date. ${failed.summary}` : failed.summary}
        </span>
        <span class="row-trailing">
          <button
            type="button"
            class="link-button"
            tabIndex={-1}
            onClick={event => { event.stopPropagation(); onFix(failed); }}
          >
            {failed.isAuth ? 'Update token' : 'Retry'}
          </button>
          <button
            type="button"
            class="link-button"
            tabIndex={-1}
            aria-expanded={showRaw}
            onClick={event => { event.stopPropagation(); setShowRaw(open => !open); }}
          >
            {showRaw ? 'Hide details' : 'Details'}
          </button>
        </span>
      </div>
      {showRaw && <pre class="failure-raw">{failed.raw}</pre>}
    </div>
  );
}

/**
 * The tree: failed sources, then each source, its projects and their components, as ARIA tree items with a roving
 * `tabindex`. Only rows in `rows` are drawn, so a search or a collapsed group removes them.
 *
 * @param props See {@link TreeProps}.
 * @returns     The `role="tree"` element.
 */
export function Tree(props: TreeProps) {
  const { sources, failures, rows, terms, search, focusedKey, selectedKey, menuKey, infos, chosen } = props;
  const visible = new Map(rows.map(row => [row.key, row]));
  const common = (key: string) => ({
    rowKey: key, selected: key === selectedKey, focused: key === focusedKey, onActivate: props.onActivate,
  });

  return (
    <div class="tree" role="tree" aria-label="GitLab CI/CD components">
      {failures.map(failed => (
        <FailureRow
          failed={failed}
          selected={failureKey(failed) === selectedKey}
          focused={failureKey(failed) === focusedKey}
          onActivate={props.onActivate}
          onFix={props.onFixFailure}
        />
      ))}
      {sources.filter(source => visible.has(sourceKey(source))).map(source => {
        const sKey = sourceKey(source);
        const sourceTotal = source.projects.reduce((sum, project) => sum + project.components.length, 0);
        return (
          <GroupRow
            {...common(sKey)}
            level={0}
            expanded={visible.get(sKey)?.expanded ?? false}
            label={<>
              <span class="row-name">{source.source}</span>
              <span class="row-count">{sourceTotal}</span>
            </>}
          >
            {source.projects.filter(project => visible.has(projectKey(source, project))).map(project => {
              const pKey = projectKey(source, project);
              const matched = search
                ? project.components.filter(c => search.components.has(componentKey(source, project, c))).length
                : undefined;
              return (
                <GroupRow
                  {...common(pKey)}
                  level={1}
                  expanded={visible.get(pKey)?.expanded ?? false}
                  label={<>
                    <span class="row-name">{project.name}</span>
                    <span class="row-description">
                      <Highlight text={`${project.gitlabInstance}/${project.path}`} terms={terms} />
                    </span>
                    <span class="row-count">{countLabel(project.components.length, matched)}</span>
                  </>}
                >
                  {project.components.length === 0 && <div class="row level-2 row-empty">No components in this project</div>}
                  {project.components.filter(c => visible.has(componentKey(source, project, c))).map(component => {
                    const cKey = componentKey(source, project, component);
                    const key = versionKey(component);
                    return (
                      <ComponentRow
                        {...common(cKey)}
                        component={component}
                        info={infos.get(key)}
                        chosen={chosen.get(key)}
                        terms={terms}
                        menuOpen={menuKey === cKey}
                        actions={props.actions}
                      />
                    );
                  })}
                </GroupRow>
              );
            })}
          </GroupRow>
        );
      })}
    </div>
  );
}

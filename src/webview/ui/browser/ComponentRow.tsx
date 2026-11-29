import type { BrowserComponent } from '../../../providers/componentBrowserMessages';
import { Icon } from '../../views/icons';
import { Highlight } from '../common/Highlight';
import { Menu, type MenuItem } from '../common/Menu';
import { plainText } from '../common/text';
import { effectiveVersion, versionLabel, versionsOf, type VersionInfo } from './versions';

/** What a component row can ask of the app. Each takes the version the row was showing when clicked. */
export interface ComponentActions {
  insert: (component: BrowserComponent, version: string) => void;
  details: (component: BrowserComponent, version: string) => void;
  pick: (component: BrowserComponent, version: string) => void;
  setDefault: (component: BrowserComponent, version: string) => void;
  alwaysLatest: (component: BrowserComponent) => void;
  retryVersions: (component: BrowserComponent) => void;
  /** Open the version menu of the row with this key, or close it with null. */
  openMenu: (key: string | null) => void;
  closeMenu: (restoreFocus: boolean) => void;
}

interface ComponentRowProps {
  rowKey: string;
  component: BrowserComponent;
  info: VersionInfo | undefined;
  chosen: string | undefined;
  terms: readonly string[];
  selected: boolean;
  focused: boolean;
  menuOpen: boolean;
  actions: ComponentActions;
  onActivate: (key: string) => void;
}

function menuItems(
  { component, version, versions, actions }:
  { component: BrowserComponent; version: string; versions: readonly string[]; actions: ComponentActions },
): MenuItem[] {
  const choices = versions.map((tag): MenuItem => ({
    id: tag, label: versionLabel(component, tag), checked: tag === version, run: () => actions.pick(component, tag),
  }));
  return [
    ...choices,
    {
      id: 'setDefault',
      label: `Set ${versionLabel(component, version)} as default version`,
      separatorBefore: true,
      run: () => actions.setDefault(component, version),
    },
    { id: 'latest', label: 'Always use latest version', run: () => actions.alwaysLatest(component) },
  ];
}

/** The version pill: the chosen version, a spinner while versions load, or a retry after a failure. */
function VersionPill(
  props: Pick<ComponentRowProps, 'rowKey' | 'component' | 'info' | 'menuOpen' | 'actions'> & { version: string },
) {
  const { rowKey, component, info, menuOpen, actions, version } = props;
  if (info?.status === 'loading') {
    return <span class="pill pill-loading" role="status" aria-label="Loading versions"><span class="spinner" /></span>;
  }
  if (info?.status === 'error') {
    return (
      <button
        type="button"
        class="pill pill-error"
        tabIndex={-1}
        title="Could not load versions. Click to retry."
        onClick={event => { event.stopPropagation(); actions.retryVersions(component); }}
      >
        <Icon name="warning" size={12} /> retry
      </button>
    );
  }
  if (version === '') {
    return <span class="pill pill-empty">no versions</span>;
  }
  const open = (event: Event) => { event.preventDefault(); event.stopPropagation(); actions.openMenu(menuOpen ? null : rowKey); };
  return (
    <button
      type="button"
      class="pill"
      tabIndex={-1}
      aria-haspopup="menu"
      aria-expanded={menuOpen}
      title="Choose version (V). Right-click to set a default."
      onClick={open}
      onContextMenu={open}
    >
      {versionLabel(component, version)}
      <Icon name="chevronDown" size={12} />
    </button>
  );
}

/**
 * One component: icon, name, a one-line description, its version pill, and Insert and Details buttons that appear on the
 * hovered or focused row. Names and descriptions are drawn as text, with search matches in `<mark>`.
 *
 * @param props See {@link ComponentRowProps}.
 * @returns     A `treeitem` element.
 */
export function ComponentRow(props: ComponentRowProps) {
  const { rowKey, component, info, chosen, terms, selected, focused, menuOpen, actions, onActivate } = props;
  const version = effectiveVersion(component, info, chosen);
  const description = plainText(component.description);
  const stop = (run: () => void) => (event: Event) => { event.stopPropagation(); run(); };

  return (
    <div
      class="treeitem"
      role="treeitem"
      aria-level={3}
      aria-selected={selected}
      aria-label={description ? `${component.name}: ${description}` : component.name}
      data-key={rowKey}
      tabIndex={focused ? 0 : -1}
    >
      <div class="row level-2" onClick={() => onActivate(rowKey)}>
        <span class="row-icon"><Icon name="package" /></span>
        <span class="row-name"><Highlight text={component.name} terms={terms} /></span>
        {description && <span class="row-description"><Highlight text={description} terms={terms} /></span>}
        <span class="row-trailing">
          <span class="menu-anchor">
            <VersionPill rowKey={rowKey} component={component} info={info} menuOpen={menuOpen} actions={actions} version={version} />
            {menuOpen && (
              <Menu
                label={`Versions of ${component.name}`}
                items={menuItems({ component, version, versions: versionsOf(component, info), actions })}
                onClose={actions.closeMenu}
              />
            )}
          </span>
          <span class="row-actions">
            <button
              type="button"
              class="icon-button"
              tabIndex={-1}
              aria-label={`Insert ${component.name}`}
              title="Insert (Enter)"
              disabled={version === ''}
              onClick={stop(() => actions.insert(component, version))}
            >
              <Icon name="add" />
            </button>
            <button
              type="button"
              class="icon-button"
              tabIndex={-1}
              aria-label={`Details of ${component.name}`}
              title="Details (Space)"
              disabled={version === ''}
              onClick={stop(() => actions.details(component, version))}
            >
              <Icon name="preview" />
            </button>
          </span>
        </span>
      </div>
    </div>
  );
}

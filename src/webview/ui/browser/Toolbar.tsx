import { useRef, useState } from 'preact/hooks';
import { Icon } from '../../views/icons';
import { Menu, type MenuItem } from '../common/Menu';

interface ToolbarProps {
  query: string;
  /** "N of M" is shown while a query is active. */
  counts: { matched: number; total: number } | null;
  onQuery: (query: string) => void;
  onRefresh: () => void;
  onUpdateCache: () => void;
  onResetCache: () => void;
  onOpenSettings: () => void;
  /** Down Arrow in the search box hands focus to the tree, as in VS Code's own filtered lists. */
  onFocusTree: () => void;
  searchRef: { current: HTMLInputElement | null };
}

/**
 * Search box and the Refresh and More buttons. Refresh is the one action used all the time; Update Cache, Reset Cache
 * and Open Settings sit behind More.
 *
 * @param props See {@link ToolbarProps}.
 * @returns     The toolbar element.
 */
export function Toolbar(props: ToolbarProps) {
  const { query, counts, onQuery, searchRef } = props;
  const [menuOpen, setMenuOpen] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const items: MenuItem[] = [
    { id: 'updateCache', label: 'Update Cache', run: props.onUpdateCache },
    { id: 'resetCache', label: 'Reset Cache', run: props.onResetCache },
    { id: 'openSettings', label: 'Open Settings', separatorBefore: true, run: props.onOpenSettings },
  ];

  return (
    <div class="toolbar" role="toolbar" aria-label="Component browser">
      <div class="search">
        <span class="search-icon"><Icon name="search" size={14} /></span>
        <input
          ref={searchRef}
          type="text"
          class="search-input"
          aria-label="Search components"
          placeholder="Search components"
          value={query}
          onInput={event => onQuery((event.currentTarget as HTMLInputElement).value)}
          onKeyDown={event => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              props.onFocusTree();
              return;
            }
            if (event.key === 'Escape' && query !== '') {
              event.preventDefault();
              onQuery('');
            }
          }}
        />
        {counts && <span class="search-count" aria-live="polite">{counts.matched} of {counts.total}</span>}
        {query !== '' && (
          <button type="button" class="icon-button" aria-label="Clear search" title="Clear search" onClick={() => onQuery('')}>
            <Icon name="close" size={14} />
          </button>
        )}
      </div>
      <button
        type="button"
        class="icon-button"
        aria-label="Refresh components"
        title="Refresh components"
        onClick={props.onRefresh}
      >
        <Icon name="refresh" />
      </button>
      <div class="menu-anchor">
        <button
          ref={moreButton}
          type="button"
          class="icon-button"
          aria-label="More actions"
          title="More actions"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(open => !open)}
        >
          <Icon name="more" />
        </button>
        {menuOpen && (
          <Menu
            label="More actions"
            items={items}
            onClose={restoreFocus => {
              setMenuOpen(false);
              if (restoreFocus) {
                moreButton.current?.focus();
              }
            }}
          />
        )}
      </div>
    </div>
  );
}

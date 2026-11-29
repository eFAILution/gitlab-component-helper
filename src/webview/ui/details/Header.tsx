import { Icon } from '../../views/icons';
import type { VersionChoice } from './model';

interface HeaderProps {
  name: string;
  choices: readonly VersionChoice[];
  selected: string;
  newer: VersionChoice | null;
  busy: boolean;
  status: { text: string; isError: boolean } | null;
  canInsert: boolean;
  onSelect: (tag: string) => void;
  onRefreshVersions: () => void;
  onInsert: () => void;
}

/**
 * The sticky header: package icon, name, version picker, a hint when a newer release exists, and Insert, which stays in
 * view however far the inputs scroll.
 *
 * @param props See {@link HeaderProps}.
 * @returns     The header element.
 */
export function Header(props: HeaderProps) {
  const { name, choices, selected, newer, busy, status, canInsert } = props;
  return (
    <header class="header">
      <span class="header-icon"><Icon name="package" size={18} /></span>
      <h1 class="header-name">{name}</h1>
      <select
        class="version-select"
        aria-label="Version"
        value={selected}
        disabled={busy}
        onChange={event => props.onSelect((event.currentTarget as HTMLSelectElement).value)}
      >
        {choices.map(choice => <option value={choice.tag} selected={choice.tag === selected}>{choice.label}</option>)}
      </select>
      <button
        type="button"
        class="icon-button"
        aria-label="Refresh versions"
        title="Refresh versions"
        disabled={busy}
        onClick={props.onRefreshVersions}
      >
        <Icon name="refresh" />
      </button>
      {newer && (
        <button
          type="button"
          class="newer-hint"
          title={`Switch to ${newer.label}`}
          onClick={() => props.onSelect(newer.tag)}
        >
          <Icon name="arrowUp" size={12} /> {newer.label}
        </button>
      )}
      {busy && <span class="spinner" role="status" aria-label="Loading"></span>}
      {status && <span class={`header-status${status.isError ? ' header-status-error' : ''}`} role="status">{status.text}</span>}
      <span class="header-spacer"></span>
      <button type="button" class="button" disabled={!canInsert} onClick={props.onInsert}>
        <Icon name="add" /> Insert
      </button>
    </header>
  );
}

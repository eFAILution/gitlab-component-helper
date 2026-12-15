import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { Icon } from '../../views/icons';
import { menuTarget } from './menuNav';

/** One entry in a {@link Menu}. */
export interface MenuItem {
  id: string;
  label: string;
  /** Present for a radio choice: whether it is the current one. Absent for a plain command. */
  checked?: boolean;
  /** Draws a divider above the item. */
  separatorBefore?: boolean;
  run: () => void;
}

interface MenuProps {
  label: string;
  items: readonly MenuItem[];
  /** Opens above its anchor instead of below, for a trigger near the bottom of the view. */
  openUp?: boolean;
  onClose: (restoreFocus: boolean) => void;
}

/**
 * A popup menu with the keyboard behaviour VS Code users expect: arrows, Home and End move, Enter and Space choose,
 * Escape closes. It takes focus on open, closes on an outside click, and runs the chosen item then closes.
 *
 * @param props See {@link MenuProps}.
 * @returns     The menu element, to be rendered inside a `position: relative` anchor.
 */
export function Menu({ label, items, openUp, onClose }: MenuProps) {
  const root = useRef<HTMLDivElement>(null);
  const buttons = () => [...(root.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];

  useLayoutEffect(() => {
    const all = buttons();
    (all.find(button => button.getAttribute('aria-checked') === 'true') ?? all[0])?.focus();
  }, []);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      // The trigger sits in the same anchor and toggles the menu itself, so it is not an outside click.
      if (event.target instanceof Node && !root.current?.parentElement?.contains(event.target)) {
        onClose(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown, true);
    return () => document.removeEventListener('mousedown', onPointerDown, true);
  }, [onClose]);

  const onKeyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      onClose(true);
      return;
    }
    const all = buttons();
    const target = menuTarget(all.length, all.indexOf(document.activeElement as HTMLButtonElement), event.key);
    if (target !== null) {
      event.preventDefault();
      all[target]?.focus();
    }
  };

  const choose = (item: MenuItem) => {
    onClose(true);
    item.run();
  };

  return (
    <div ref={root} class={`menu${openUp ? ' menu-up' : ''}`} role="menu" aria-label={label} onKeyDown={onKeyDown}>
      {items.map(item => (
        <>
          {item.separatorBefore && <div class="menu-separator" role="separator" />}
          <button
            type="button"
            class="menu-item"
            role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={item.checked}
            onClick={() => choose(item)}
          >
            <span class="menu-check">{item.checked === true && <Icon name="check" size={14} />}</span>
            <span class="menu-label">{item.label}</span>
          </button>
        </>
      ))}
    </div>
  );
}

/**
 * Keyboard behaviour of a popup menu: which item an arrow, Home or End key moves to. Pure so it can be tested.
 */

/**
 * Next item to focus in a menu.
 *
 * @param count   Number of enabled items.
 * @param current Index now focused, or -1 when none is.
 * @param key     The key pressed.
 * @returns       The new index, wrapping at the ends for the arrows; null when the key does not move focus.
 */
export function menuTarget(count: number, current: number, key: string): number | null {
  if (count === 0) {
    return null;
  }
  switch (key) {
    case 'ArrowDown':
      return (current + 1) % count;
    case 'ArrowUp':
      return current <= 0 ? count - 1 : current - 1;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

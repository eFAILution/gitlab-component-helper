import { useEffect, useState } from 'preact/hooks';

/**
 * A value that follows `value` after it has stopped changing for `delayMs`.
 *
 * @param value   The fast-changing input, such as the text in a search box.
 * @param delayMs How long the input must hold still.
 * @returns       The settled value.
 */
export function useDebounced<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}

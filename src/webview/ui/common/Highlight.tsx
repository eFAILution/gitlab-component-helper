import { findMatchRanges, splitByRanges } from '../browser/search';

/**
 * Text with the parts that match a search wrapped in `<mark>`.
 *
 * Built from text nodes and elements, never HTML, so publisher-controlled text cannot inject markup.
 *
 * @param props.text  The text to show.
 * @param props.terms Search terms from `parseQuery`; empty shows the text unmarked.
 * @returns           Text and `<mark>` children, for use inside any element.
 */
export function Highlight({ text, terms }: { text: string; terms: readonly string[] }) {
  if (terms.length === 0) {
    return <>{text}</>;
  }
  return (
    <>
      {splitByRanges(text, findMatchRanges(text, terms)).map(segment =>
        segment.match ? <mark>{segment.text}</mark> : segment.text
      )}
    </>
  );
}

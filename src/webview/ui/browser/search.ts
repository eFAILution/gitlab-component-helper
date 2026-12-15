/**
 * Search for the Component Browser: which components match a query, and where in a string to highlight.
 *
 * Pure and `vscode`-free so the unit suite drives it directly.
 */

import type { BrowserSource } from '../../../providers/componentBrowserMessages';
import { plainText } from '../common/text';
import { componentKey, projectKey, sourceKey } from './treeRows';

/** A half-open `[start, end)` span of a string. */
export interface MatchRange {
  start: number;
  end: number;
}

/** A piece of a string, flagged when it falls inside a match. */
export interface TextSegment {
  text: string;
  match: boolean;
}

/**
 * Split a query into the lower-case terms a component must all contain.
 *
 * @param query The text in the search box.
 * @returns     Distinct non-empty terms; empty for a blank query.
 */
export function parseQuery(query: string): string[] {
  return [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))];
}

/**
 * Find where any term occurs in `text`, ignoring case.
 *
 * @param text  The string to search.
 * @param terms Terms from {@link parseQuery}.
 * @returns     Sorted, non-overlapping ranges; overlapping or touching hits from different terms are merged.
 */
export function findMatchRanges(text: string, terms: readonly string[]): MatchRange[] {
  const haystack = text.toLowerCase();
  const hits = terms.flatMap(term => occurrences(haystack, term));
  const sorted = [...hits].sort((a, b) => a.start - b.start || a.end - b.end);
  return sorted.reduce<MatchRange[]>((merged, hit) => {
    const last = merged[merged.length - 1];
    if (last && hit.start <= last.end) {
      return [...merged.slice(0, -1), { start: last.start, end: Math.max(last.end, hit.end) }];
    }
    return [...merged, hit];
  }, []);
}

function occurrences(haystack: string, term: string): MatchRange[] {
  const found: MatchRange[] = [];
  if (term === '') {
    return found;
  }
  for (let at = haystack.indexOf(term); at !== -1; at = haystack.indexOf(term, at + term.length)) {
    found.push({ start: at, end: at + term.length });
  }
  return found;
}

/**
 * Cut `text` into plain and matched pieces, for rendering as text nodes and `<mark>` elements.
 *
 * @param text   The string to cut.
 * @param ranges Ranges from {@link findMatchRanges}; they must be sorted and non-overlapping.
 * @returns      Segments whose texts concatenate back to `text`; a single plain segment when nothing matched.
 */
export function splitByRanges(text: string, ranges: readonly MatchRange[]): TextSegment[] {
  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const { start, end } of ranges) {
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), match: false });
    }
    segments.push({ text: text.slice(start, end), match: true });
    cursor = end;
  }
  if (cursor < text.length || segments.length === 0) {
    segments.push({ text: text.slice(cursor), match: false });
  }
  return segments;
}

/** What a query leaves visible in the tree. */
export interface SearchResult {
  /** Keys of the components that match. */
  components: ReadonlySet<string>;
  /** Keys of the sources and projects that hold at least one match. */
  groups: ReadonlySet<string>;
  matched: number;
  total: number;
}

/**
 * Whether a component matches: every term appears in its name, its description or its project path.
 *
 * @param fields The strings searched.
 * @param terms  Terms from {@link parseQuery}.
 * @returns      `true` for a blank query.
 */
export function matchesFields(
  fields: { name: string; description: string; path: string },
  terms: readonly string[],
): boolean {
  const haystacks = [fields.name, fields.description, fields.path].map(field => field.toLowerCase());
  return terms.every(term => haystacks.some(haystack => haystack.includes(term)));
}

/**
 * Apply a query to the whole tree.
 *
 * @param sources The tree as the host sent it.
 * @param query   The text in the search box.
 * @returns       The matching components, the groups that hold them, and the "N of M" counts.
 */
export function searchTree(sources: readonly BrowserSource[], query: string): SearchResult {
  const terms = parseQuery(query);
  const components = new Set<string>();
  const groups = new Set<string>();
  let total = 0;
  for (const source of sources) {
    for (const project of source.projects ?? []) {
      for (const component of project.components ?? []) {
        total += 1;
        if (!matchesFields({ name: component.name, description: plainText(component.description), path: project.path }, terms)) {
          continue;
        }
        components.add(componentKey(source, project, component));
        groups.add(projectKey(source, project));
        groups.add(sourceKey(source));
      }
    }
  }
  return { components, groups, matched: components.size, total };
}

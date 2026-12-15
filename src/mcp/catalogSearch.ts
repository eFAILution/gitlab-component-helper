/**
 * Word search over the component catalog: query parsing, ranking, and paging. Pure.
 */

import { componentKey, type CatalogEntry } from './catalogDiscovery';

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 50;
export const MAX_QUERY_LENGTH = 200;
export const MAX_QUERY_TERMS = 10;

const SCORE_NAME_EXACT = 8;
const SCORE_NAME_PART = 5;
const SCORE_PATH = 3;
const SCORE_DESCRIPTION = 2;

export interface SearchHit {
  entry: CatalogEntry;
  matchedTerms: string[];
  score: number;
}

/** Lower-case words split on whitespace and commas: distinct, non-empty, first {@link MAX_QUERY_TERMS}. */
export function parseSearchQuery(query: string): string[] {
  const words = query.toLowerCase().split(/[\s,]+/).filter((word) => word.length > 0);
  return [...new Set(words)].slice(0, MAX_QUERY_TERMS);
}

function termScore(entry: CatalogEntry, term: string): number {
  const name = entry.name.toLowerCase();
  if (name === term) return SCORE_NAME_EXACT;
  if (name.includes(term)) return SCORE_NAME_PART;
  if (entry.sourcePath.toLowerCase().includes(term)) return SCORE_PATH;
  if (entry.description.toLowerCase().includes(term)) return SCORE_DESCRIPTION;
  return 0;
}

function scoreEntry(entry: CatalogEntry, terms: readonly string[]): SearchHit {
  const scored = terms.map((term) => ({ term, score: termScore(entry, term) })).filter(({ score }) => score > 0);
  return {
    entry,
    matchedTerms: scored.map(({ term }) => term),
    score: scored.reduce((sum, { score }) => sum + score, 0),
  };
}

function compareHits(a: SearchHit, b: SearchHit): number {
  if (a.matchedTerms.length !== b.matchedTerms.length) return b.matchedTerms.length - a.matchedTerms.length;
  if (a.score !== b.score) return b.score - a.score;
  const [keyA, keyB] = [componentKey(a.entry), componentKey(b.entry)];
  return keyA < keyB ? -1 : keyA > keyB ? 1 : 0;
}

/** Every entry for no terms (catalog order); else entries matching at least one term, best first. */
export function searchCatalog(entries: readonly CatalogEntry[], terms: readonly string[]): SearchHit[] {
  if (terms.length === 0) return entries.map((entry) => ({ entry, matchedTerms: [], score: 0 }));
  return entries
    .map((entry) => scoreEntry(entry, terms))
    .filter((hit) => hit.matchedTerms.length > 0)
    .sort(compareHits);
}

export function pageOf<T>(items: readonly T[], offset: number, limit: number): { page: T[]; nextOffset?: number } {
  const start = Math.max(0, Math.floor(offset));
  const size = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(limit)));
  const end = start + size;
  return { page: items.slice(start, end), ...(end < items.length ? { nextOffset: end } : {}) };
}

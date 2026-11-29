/**
 * Cheap, line-based facts about the component includes of a CI file, shared by the code lens and the status bar.
 * Diagnostics carry everything else, so neither needs the network or the cache.
 */

import { matchComponentValue } from '../utils/componentReference';
import type { FindingRange } from '../core/validation/findings';
import type { DiagnosticMetadata } from '../core/validation/metadata';

export interface ComponentIncludeLine {
  line: number;
  /** The reference as written, including any `@version`. */
  reference: string;
  /** The component's own name: the last path segment, without the version. */
  name: string;
}

/** A diagnostic reduced to its position and metadata. */
export interface DiagnosticFact {
  range: FindingRange;
  metadata?: DiagnosticMetadata;
}

export function componentNameOf(reference: string): string {
  const base = reference.split('@')[0];
  return base.split('/').filter(Boolean).pop() ?? base;
}

export function scanComponentIncludes(lines: readonly string[]): ComponentIncludeLine[] {
  return lines.flatMap((text, line) => {
    const match = matchComponentValue(text);
    return match ? [{ line, reference: match.value, name: componentNameOf(match.value) }] : [];
  });
}

export function countOutdated(facts: readonly DiagnosticFact[]): number {
  return facts.filter(fact => fact.metadata?.code === 'outdated-component-version').length;
}

export interface IncludeLineSummary {
  /** The update available for the pinned version on this line. */
  update?: { latestVersion: string; range: FindingRange };
  missingInputCount: number;
}

/** What the diagnostics say about the include declared on `line`. */
export function summarizeIncludeLine(line: number, facts: readonly DiagnosticFact[]): IncludeLineSummary {
  const onLine = facts.filter(fact => fact.range.line === line);
  const outdated = onLine.find(fact => fact.metadata?.code === 'outdated-component-version');
  const update = outdated?.metadata?.code === 'outdated-component-version'
    ? { latestVersion: outdated.metadata.latestVersion, range: outdated.range }
    : undefined;
  return {
    update,
    missingInputCount: onLine.filter(fact => fact.metadata?.code === 'missing-required-input').length,
  };
}

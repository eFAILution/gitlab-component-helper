/**
 * The components the workspace's CI files already include, keyed by component, so search can flag them.
 */

import { parseComponentRef } from '../../core/validation/componentLookup';
import { componentKey } from '../catalogDiscovery';
import { collectCiFiles } from './ciFiles';
import type { ToolContext } from './context';
import { cleanPath } from './sanitize';
import { usagesOf } from './usageTools';

export const MAX_INCLUDED_AT = 20;

export interface IncludedAt {
  file: string;
  /** 0-based, as in `list_component_usages`. */
  line: number;
  version?: string;
}

export interface IncludedComponents {
  byKey: ReadonlyMap<string, IncludedAt[]>;
  /** The CI file walk hit its cap. */
  truncated: boolean;
}

function locationOf(file: string, usage: Record<string, unknown>): { key: string; at: IncludedAt } | undefined {
  if (usage.kind !== 'component' || typeof usage.url !== 'string') return undefined;
  const identity = parseComponentRef(usage.url);
  if (!identity) return undefined;
  return {
    key: componentKey(identity),
    at: {
      file: cleanPath(file),
      line: typeof usage.line === 'number' ? usage.line : 0,
      ...(typeof usage.version === 'string' ? { version: usage.version } : {}),
    },
  };
}

export async function collectIncludedComponents(context: ToolContext): Promise<IncludedComponents> {
  const { files, truncated } = await collectCiFiles(context.workspace);
  const byKey = new Map<string, IncludedAt[]>();
  for (const file of files) {
    const usages = (await usagesOf(context, file)) ?? [];
    usages.forEach((usage) => {
      const location = locationOf(file, usage);
      if (!location) return;
      const known = byKey.get(location.key) ?? [];
      if (known.length < MAX_INCLUDED_AT) byKey.set(location.key, [...known, location.at]);
    });
  }
  return { byKey, truncated };
}

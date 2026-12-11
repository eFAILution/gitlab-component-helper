/**
 * Markdown shared by the hover card and the completion documentation pane: the component description followed by a
 * compact input list. Pure, so both surfaces and the unit suite use the same output.
 */

import { neutralizeCommandLinks } from '../utils/markdownSanitize';
import type { ComponentParameter, ParameterDefault } from '../types/git-component';

const DEFAULT_INPUT_TYPE = 'string';

/** Collapse a multi-line description onto one line so an input stays on one row. */
function singleLine(text: string): string {
  return neutralizeCommandLinks(text.replace(/\s+/g, ' ').trim());
}

/**
 * Characters that would start markdown formatting inside a bold or italic span. `_` is left alone: input names use it
 * inside words (`chart_name`), where it never starts emphasis, and escaping it would hide the name from plain-text search.
 */
const MARKDOWN_SPECIAL = /[\\`*[\]<>~|#]/g;

/** Remote text shown inside `**…**` or `*…*`, with markdown characters escaped so it renders as written. */
function plainText(text: string): string {
  return neutralizeCommandLinks(text).replace(MARKDOWN_SPECIAL, (char) => `\\${char}`);
}

/** `= \`value\`` for a declared default, rendered the way YAML shows it. An empty string shows as `""`. */
function renderDefault(value: ParameterDefault): string {
  const text = Array.isArray(value) ? `[${value.join(', ')}]` : String(value);
  return `= \`${(text || '""').replace(/`/g, "'")}\``;
}

/**
 * One input as a markdown list item. Each part has its own style so they read apart at a glance: the name in bold, the
 * type (and whether it's required) in italics, the default in code, then the description.
 *
 * `- **env** *string, required* · Target` or `- **debug** *boolean* = \`false\` · Debug mode`
 */
export function buildInputLine(param: ComponentParameter): string {
  const type = plainText(param.type || DEFAULT_INPUT_TYPE);
  const typeLabel = param.required ? `*${type}, required*` : `*${type}*`;
  const defaultLabel = !param.required && param.default !== undefined ? ` ${renderDefault(param.default)}` : '';
  const head = `**${plainText(param.name)}** ${typeLabel}${defaultLabel}`;
  const description = singleLine(param.description ?? '');
  return description ? `- ${head} · ${description}` : `- ${head}`;
}

/** The input list, one line per input. Empty string when there are no inputs. */
export function buildInputListMarkdown(parameters: readonly ComponentParameter[] | undefined): string {
  if (!parameters || parameters.length === 0) return '';
  return parameters.map(buildInputLine).join('\n');
}

/**
 * Description paragraph, a blank line, then the input list. Either part is skipped when empty.
 */
export function buildComponentDocsMarkdown(source: {
  description?: string;
  parameters?: readonly ComponentParameter[];
}): string {
  const description = neutralizeCommandLinks((source.description ?? '').trim());
  const inputs = buildInputListMarkdown(source.parameters);
  return [description, inputs].filter(Boolean).join('\n\n');
}

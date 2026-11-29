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

/** `= \`value\`` for a declared default, rendered the way YAML shows it. */
function renderDefault(value: ParameterDefault): string {
  const text = Array.isArray(value) ? `[${value.join(', ')}]` : String(value);
  return `= \`${text.replace(/`/g, "'")}\``;
}

/**
 * One input as a markdown list item: `name` type, **required** or `= default`, then the description.
 */
export function buildInputLine(param: ComponentParameter): string {
  const type = param.type || DEFAULT_INPUT_TYPE;
  const state = param.required
    ? '**required**'
    : param.default !== undefined
      ? renderDefault(param.default)
      : undefined;
  const separator = param.required ? ', ' : ' ';
  const head = state ? `\`${param.name}\` ${type}${separator}${state}` : `\`${param.name}\` ${type}`;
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

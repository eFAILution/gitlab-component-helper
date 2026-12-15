/**
 * Defence in depth for markdown built from remote text (component and input descriptions from a GitLab spec).
 * The real guard is rendering that text in an untrusted `MarkdownString`; this makes sure a `command:` link in it is
 * not even shaped like one. Pure, no `vscode` imports.
 */

const ZERO_WIDTH_SPACE = '\u200B';
const COMMAND_SCHEME = /command(\s*):/gi;
const ENTITY_START = /&(?=#|[a-zA-Z]+;)/g;

/**
 * Break any `command:` scheme and any HTML entity (which could spell one) in remote text.
 *
 * @param text Text taken from a remote spec.
 * @returns    The text with `command:` links defused and entities shown literally.
 */
export function neutralizeCommandLinks(text: string): string {
  return text.replace(ENTITY_START, '&amp;').replace(COMMAND_SCHEME, `command$1${ZERO_WIDTH_SPACE}:`);
}

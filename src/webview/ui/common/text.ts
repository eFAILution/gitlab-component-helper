/**
 * Text helpers shared by the webview UIs. Pure and `vscode`-free.
 */

/**
 * Reduce a description's inline Markdown to the words a reader sees, for one-line display where markup would only add
 * noise. Links keep their label, code spans lose their backticks, and runs of whitespace collapse to one space.
 *
 * @param value A raw description, possibly with inline Markdown.
 * @returns     Plain single-line text.
 */
export function plainText(value: string): string {
  return value
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

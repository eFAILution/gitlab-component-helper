import { renderInlineMarkdown } from '../../inlineMarkdown';

/**
 * A publisher's description with inline Markdown. The text is HTML-escaped before the few supported patterns are turned
 * into tags, and links accept only `http(s)`, so nothing in it can inject markup.
 *
 * @param props.text  The raw description.
 * @param props.class The wrapping element's class.
 * @returns           A `<div>` holding the formatted markup.
 */
export function Markdown({ text, class: className }: { text: string; class?: string }) {
  return <div class={className} dangerouslySetInnerHTML={{ __html: renderInlineMarkdown(text) }} />;
}

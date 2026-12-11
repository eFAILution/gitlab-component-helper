/**
 * The one routine behind both the details panel's "Will insert" preview and the text Insert writes.
 *
 * `vscode`-free, so the panel's client script bundles it and the extension host imports it: the preview cannot drift
 * from the insertion because they are the same function call.
 */

import { generateComponentText, type GeneratableComponent } from './componentBrowserGenerate';

/** One input the user ticked, with the raw text in its value field. */
export interface InputSelection {
  name: string;
  value: string;
}

/**
 * Narrow a webview-supplied value to a list of {@link InputSelection}. Entries of another shape are dropped, and a
 * name that repeats keeps its first entry, so a hostile message cannot emit the same key twice.
 *
 * @param value An `inputs` field from a webview message.
 * @returns     The well-formed selections, in order.
 */
export function readInputSelections(value: unknown): InputSelection[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const selections: InputSelection[] = [];
  for (const entry of value) {
    const name: unknown = entry?.name;
    const text: unknown = entry?.value;
    if (typeof name !== 'string' || typeof text !== 'string' || seen.has(name)) {
      continue;
    }
    seen.add(name);
    selections.push({ name, value: text });
  }
  return selections;
}

/**
 * Build the `- component:` entry for a component at a version, with exactly the ticked inputs.
 *
 * @param component  The component, at the version to write.
 * @param selections The ticked inputs and their field text; empty writes no `inputs:` block.
 * @param serverFqdn GitLab host of the target file's repository, when known.
 * @returns          The YAML snippet.
 */
export function buildInsertSnippet(
  component: GeneratableComponent,
  selections: readonly InputSelection[],
  serverFqdn?: string,
): string {
  return generateComponentText(
    component,
    false,
    selections.map(selection => selection.name),
    null,
    serverFqdn,
    new Map(selections.map(selection => [selection.name, selection.value])),
  );
}

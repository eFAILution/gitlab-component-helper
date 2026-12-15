/**
 * Shapes shared by the host and the details webview, and the pure logic behind its inputs form and version hint.
 *
 * `vscode`-free: the webview bundle imports it, and the unit suite drives it directly.
 */

import { displayDefault } from '../../../providers/componentBrowserGenerate';
import { buildInsertSnippet, type InputSelection } from '../../../providers/componentInputSelection';
import { stripTagPrefix } from '../../../services/component/tagScoping';
import type { ComponentParameter } from '../../../types/git-component';
import { compareSemver } from '../../../utils/semver';

/** The component fields the panel shows and previews. Matches what the host holds for the version on screen. */
export interface DetailsComponent {
  name: string;
  description: string;
  version: string;
  sourcePath: string;
  gitlabInstance: string;
  /** The reference as written in the file, so a variable form such as `${CI_SERVER_FQDN}/...` survives a preview. */
  originalUrl?: string;
  parameters: ComponentParameter[];
  summary?: string;
  usage?: string;
  notes: string[];
  rawYaml: string;
  /** The source's tag template; its presence marks a monorepo and drives prefix-stripped version labels. */
  tagPattern?: string;
}

/** A link target the host validated. The panel shows the URL as a tooltip and asks the host to open it by name. */
export interface DetailsLinks {
  documentationUrl?: string;
  templateFileUrl?: string;
}

/** Everything the panel needs to draw itself, embedded in the document. */
export interface DetailsState {
  component: DetailsComponent;
  availableVersions: string[];
  /** Whether `availableVersions` is the full list; when not, the panel asks the host for it. */
  versionsLoaded: boolean;
  links: DetailsLinks;
  /** GitLab host of the file the snippet will go into, so the preview writes `$CI_SERVER_FQDN` as Insert does. */
  serverFqdn?: string;
  /** Inputs already set on the include being edited, to open ticked with their values. */
  initialInputs: InputSelection[];
}

/** Messages the host posts to the details webview. */
export type DetailsHostMessage =
  | { command: 'versionsLoaded'; versions: string[]; currentVersion: string }
  | { command: 'versionsError'; error: string }
  | { command: 'componentDetailsUpdated'; component: DetailsComponent; links: DetailsLinks }
  | { command: 'versionChangeError'; error: string };

/** One input's row state. */
export interface InputField {
  checked: boolean;
  value: string;
}

/** Row state by input name. A `Map`: names are publisher-controlled, and `__proto__` is a legal one. */
export type InputForm = ReadonlyMap<string, InputField>;

/**
 * The form a panel opens with: required inputs ticked, each value field holding the input's default. Inputs already set
 * on the include being edited open ticked with their current values instead.
 *
 * @param parameters The component's inputs.
 * @param existing   Inputs already set on the include, if this is an edit.
 * @returns          One row per input.
 */
export function initialForm(parameters: readonly ComponentParameter[], existing: readonly InputSelection[] = []): InputForm {
  const set = new Map(existing.map(selection => [selection.name, selection.value]));
  return new Map(parameters.map((param): [string, InputField] => {
    const current = set.get(param.name);
    return [param.name, current === undefined
      ? { checked: param.required, value: displayDefault(param) }
      : { checked: true, value: current }];
  }));
}

/**
 * Carry the user's edits over to another version's inputs. Inputs the new version still has keep their tick and text;
 * new ones start as {@link initialForm} would have them.
 *
 * @param previous   The form before the switch.
 * @param parameters The new version's inputs.
 * @returns          One row per input of the new version.
 */
export function reconcileForm(previous: InputForm, parameters: readonly ComponentParameter[]): InputForm {
  const fresh = initialForm(parameters);
  return new Map(parameters.map((param): [string, InputField] => [
    param.name, previous.get(param.name) ?? (fresh.get(param.name) as InputField),
  ]));
}

/** The ticked inputs with their text, in the component's own order. */
export function selectionsOf(parameters: readonly ComponentParameter[], form: InputForm): InputSelection[] {
  return parameters.flatMap(param => {
    const field = form.get(param.name);
    return field?.checked ? [{ name: param.name, value: field.value }] : [];
  });
}

/**
 * The YAML Insert will write for the current form: the very function the host calls, so the two cannot differ.
 *
 * @param component  The component.
 * @param version    The version picked in the panel, which may be ahead of `component.version` while a switch loads.
 * @param form       The inputs form.
 * @param serverFqdn GitLab host of the target file, when known.
 * @returns          The snippet.
 */
export function previewSnippet(
  component: DetailsComponent,
  version: string,
  form: InputForm,
  serverFqdn?: string,
): string {
  return buildInsertSnippet({ ...component, version }, selectionsOf(component.parameters, form), serverFqdn);
}

/** A version offered in the picker. */
export interface VersionChoice {
  tag: string;
  label: string;
}

/** The picker's choices; monorepo tags show without their component prefix. */
export function versionChoices(versions: readonly string[], component: DetailsComponent): VersionChoice[] {
  return versions.map(tag => ({ tag, label: stripTagPrefix(tag, component.name, component.tagPattern) }));
}

/**
 * The highest stable release newer than the one selected, for the "newer version" hint.
 *
 * Only clean `X.Y.Z` versions are compared, as the rest of the extension does; a branch or a pre-release neither
 * triggers the hint nor counts as newer.
 *
 * @param choices  The picker's choices.
 * @param selected The selected tag.
 * @returns        The newer choice, or null when the selection is current or not a release.
 */
export function newerVersion(choices: readonly VersionChoice[], selected: string): VersionChoice | null {
  const current = choices.find(choice => choice.tag === selected)?.label ?? selected;
  return choices.reduce<VersionChoice | null>((best, choice) => {
    const ahead = compareSemver(choice.label, current);
    if (ahead === null || ahead <= 0) {
      return best;
    }
    return best === null || (compareSemver(choice.label, best.label) ?? 0) > 0 ? choice : best;
  }, null);
}

/**
 * Show a parsed YAML value the way a user would type it in a value field.
 *
 * @param value A scalar or collection read from an existing include.
 * @returns     The text for the field.
 */
export function displayValue(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  return value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value ?? '');
}

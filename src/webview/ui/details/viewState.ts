/**
 * What the details panel keeps with `setState`: the version picked and the inputs form. A hidden panel is torn down, so
 * the page restores this when it mounts again.
 *
 * Pure and `vscode`-free so the unit suite drives it directly.
 */

import type { InputForm } from './model';

export interface DetailsViewState {
  selected: string | null;
  /** One entry per input, in form order: `[name, checked, value]`. */
  fields: Array<[string, boolean, string]>;
}

export const EMPTY_DETAILS_STATE: DetailsViewState = { selected: null, fields: [] };

/** The state to save for the current selection and form. */
export function toDetailsViewState(selected: string, form: InputForm): DetailsViewState {
  return { selected, fields: [...form].map(([name, field]) => [name, field.checked, field.value]) };
}

function isField(value: unknown): value is [string, boolean, string] {
  return Array.isArray(value) && value.length === 3
    && typeof value[0] === 'string' && typeof value[1] === 'boolean' && typeof value[2] === 'string';
}

/** Read a saved state back, tolerating a missing, stale or hand-edited one. */
export function readDetailsViewState(raw: unknown): DetailsViewState {
  if (typeof raw !== 'object' || raw === null) {
    return EMPTY_DETAILS_STATE;
  }
  const record = raw as Record<string, unknown>;
  return {
    selected: typeof record.selected === 'string' ? record.selected : null,
    fields: Array.isArray(record.fields) ? record.fields.filter(isField) : [],
  };
}

/**
 * Lay saved edits over a freshly built form. Only inputs the form still has are restored.
 *
 * @param form  The form built from the component.
 * @param saved The saved state.
 * @returns     The form with the saved ticks and values applied.
 */
export function restoreForm(form: InputForm, saved: DetailsViewState): InputForm {
  const restored = new Map(form);
  for (const [name, checked, value] of saved.fields) {
    if (restored.has(name)) {
      restored.set(name, { checked, value });
    }
  }
  return restored;
}

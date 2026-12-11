import type { ComponentParameter } from '../../../types/git-component';
import { Markdown } from '../common/Markdown';
import type { InputField, InputForm } from './model';

interface InputsSectionProps {
  parameters: readonly ComponentParameter[];
  form: InputForm;
  onChange: (name: string, field: InputField) => void;
}

/** One input: a checkbox, its name, type and requirement, an editable value, and the description under it. */
function InputRow({ param, field, onChange }: {
  param: ComponentParameter;
  field: InputField;
  onChange: (name: string, field: InputField) => void;
}) {
  const id = `input-${param.name}`;
  return (
    <div class={`input-row${field.checked ? '' : ' input-row-off'}`}>
      <input
        type="checkbox"
        id={id}
        class="input-check"
        checked={field.checked}
        aria-label={`Include ${param.name}`}
        onChange={event => onChange(param.name, { ...field, checked: (event.currentTarget as HTMLInputElement).checked })}
      />
      <div class="input-body">
        <div class="input-line">
          <label class="input-name" for={id}>{param.name}</label>
          <span class="chip">{param.type || 'string'}</span>
          {param.required && <span class="chip chip-required">required</span>}
          <input
            type="text"
            class="input-value"
            aria-label={`Value for ${param.name}`}
            placeholder={param.required ? 'TODO: set value' : 'empty'}
            value={field.value}
            onInput={event => onChange(param.name, { checked: true, value: (event.currentTarget as HTMLInputElement).value })}
          />
        </div>
        {param.description && <Markdown class="input-description" text={param.description} />}
      </div>
    </div>
  );
}

/**
 * The "Inputs" section: how many are included, then one row per input. Editing a value ticks its row, since a typed
 * value is a clear request to include it.
 *
 * @param props See {@link InputsSectionProps}.
 * @returns     The section element, or nothing when the component has no inputs.
 */
export function InputsSection({ parameters, form, onChange }: InputsSectionProps) {
  if (parameters.length === 0) {
    return (
      <section class="section">
        <h2 class="section-title">Inputs</h2>
        <p class="muted">This component documents no inputs.</p>
      </section>
    );
  }
  const included = parameters.filter(param => form.get(param.name)?.checked).length;
  return (
    <section class="section">
      <div class="section-heading">
        <h2 class="section-title">Inputs</h2>
        <span class="muted" aria-live="polite">{included} of {parameters.length} included</span>
      </div>
      <div class="inputs">
        {parameters.map(param => {
          const field = form.get(param.name);
          return field && <InputRow param={param} field={field} onChange={onChange} />;
        })}
      </div>
    </section>
  );
}

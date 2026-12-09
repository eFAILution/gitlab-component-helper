/**
 * The pure half of `draft_component_include`: which inputs to write and the YAML text for the entry. Every string
 * is written as a JSON-quoted scalar and every key is a plain name or a quoted one, so spec defaults and agent values
 * can never add keys or include entries.
 */

import type { ComponentParameter } from '../../types/git-component';
import { cleanName, cleanNames, cleanText, MAX_TEXT_LENGTH } from './sanitize';

export const INPUT_PLACEHOLDER = 'TODO: set value';

type Scalar = string | number | boolean;
export type InputValue = Scalar | Scalar[];

export interface PlannedInput {
  name: string;
  type: string;
  required: boolean;
  description: string;
  options?: Scalar[];
  value: InputValue;
  source: 'provided' | 'default' | 'placeholder';
}

export interface InputPlan {
  written: PlannedInput[];
  placeholders: string[];
  omitted: string[];
  /** Plain notes for the agent. They name inputs, which are cleaned. */
  warnings: string[];
}

const BARE_KEY = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
// Plain scalars YAML 1.1 and 1.2 read as something other than a string.
const RESERVED_KEY = /^(true|false|null|yes|no|on|off|y|n)$/i;
const SAFE_REFERENCE = /^[A-Za-z0-9$_.\-/:@+~]+$/;
const INTEGER_OR_DECIMAL = /^-?\d+(\.\d+)?$/;

function isScalar(value: unknown): value is Scalar {
  return typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value));
}

function isInputValue(value: unknown): value is InputValue {
  return isScalar(value) || (Array.isArray(value) && value.every(isScalar));
}

function scalarsOf(value: InputValue): Scalar[] {
  return Array.isArray(value) ? value : [value];
}

/** The first problem with the agent's inputs argument, as a message for it, or undefined. */
export function validateProvidedInputs(parameters: readonly ComponentParameter[], provided: unknown): string | undefined {
  if (provided === undefined) return undefined;
  if (typeof provided !== 'object' || provided === null || Array.isArray(provided)) {
    return 'inputs must be an object of input names to values.';
  }
  const declared = new Map(parameters.map((parameter) => [parameter.name, parameter]));
  const entries = Object.entries(provided);
  const unknown = entries.map(([name]) => name).filter((name) => !declared.has(name));
  if (unknown.length > 0) {
    return `Unknown input(s): ${cleanNames(unknown).join(', ')}. Declared inputs: ${cleanNames(parameters.map((parameter) => parameter.name)).join(', ')}.`;
  }
  return entries.map(([name, value]) => problemWith(name, value, declared.get(name))).find((problem) => problem !== undefined);
}

function problemWith(name: string, value: unknown, parameter: ComponentParameter | undefined): string | undefined {
  const label = cleanName(name);
  if (!isInputValue(value)) return `Input ${label} must be a string, number, boolean, or a list of those.`;
  const scalars = scalarsOf(value);
  if (scalars.some((item) => typeof item === 'string' && item.length > MAX_TEXT_LENGTH)) {
    return `Input ${label} is too long (max ${MAX_TEXT_LENGTH} characters).`;
  }
  const options = parameter?.options;
  if (options && options.length > 0 && !scalars.every((item) => options.some((option) => String(option) === String(item)))) {
    return `Input ${label} must be one of: ${options.map((option) => cleanText(option, 200)).join(', ')}.`;
  }
  return undefined;
}

function parseArray(text: string): Scalar[] | undefined {
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) && parsed.every(isScalar) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Turn the string forms the catalog API hands back into the declared type. Everything else is unchanged. */
function coerce(value: InputValue | null, type: string): InputValue {
  if (typeof value !== 'string') return value ?? '';
  if (type === 'boolean' && /^(true|false)$/i.test(value)) return value.toLowerCase() === 'true';
  if (type === 'number' && INTEGER_OR_DECIMAL.test(value)) return Number(value);
  if (type === 'array' && value.startsWith('[')) return parseArray(value) ?? value;
  return value;
}

function hasDefault(parameter: ComponentParameter): boolean {
  return parameter.default !== undefined && parameter.default !== null;
}

function isTooLong(value: InputValue | null | undefined): boolean {
  return scalarsOf(value ?? '').some((item) => typeof item === 'string' && item.length > MAX_TEXT_LENGTH);
}

function plannedFrom(parameter: ComponentParameter, value: InputValue, source: PlannedInput['source']): PlannedInput {
  const type = parameter.type || 'string';
  return {
    name: parameter.name,
    type,
    required: parameter.required,
    description: parameter.description,
    ...(parameter.options ? { options: parameter.options } : {}),
    value,
    source,
  };
}

/** Choose the value to write for one input, or `undefined` to leave it out. */
function chosen(
  parameter: ComponentParameter,
  provided: ReadonlyMap<string, InputValue>,
  includeOptional: boolean
): PlannedInput | undefined {
  const type = parameter.type || 'string';
  const given = provided.get(parameter.name);
  if (given !== undefined) return plannedFrom(parameter, coerce(given, type), 'provided');
  if (hasDefault(parameter) && (parameter.required || includeOptional)) {
    if (isTooLong(parameter.default)) return plannedFrom(parameter, INPUT_PLACEHOLDER, 'placeholder');
    return plannedFrom(parameter, coerce(parameter.default ?? null, type), 'default');
  }
  // A string even for number and boolean inputs: GitLab rejects it until it is filled, instead of running with a guess.
  return parameter.required ? plannedFrom(parameter, INPUT_PLACEHOLDER, 'placeholder') : undefined;
}

export function planInputs(
  parameters: readonly ComponentParameter[],
  provided: ReadonlyMap<string, InputValue>,
  includeOptional: boolean
): InputPlan {
  const picks = parameters.map((parameter) => ({ parameter, planned: chosen(parameter, provided, includeOptional) }));
  return {
    written: picks.flatMap(({ planned }) => (planned ? [planned] : [])),
    placeholders: picks.filter(({ planned }) => planned?.source === 'placeholder').map(({ parameter }) => parameter.name),
    omitted: picks.filter(({ planned }) => planned === undefined).map(({ parameter }) => parameter.name),
    warnings: picks
      .filter(({ parameter, planned }) => planned?.source === 'placeholder' && hasDefault(parameter) && isTooLong(parameter.default))
      .map(({ parameter }) => `The default of input ${cleanName(parameter.name)} was too long to copy (over ${MAX_TEXT_LENGTH} characters). Set it yourself.`),
  };
}

/** Whether a reference can be written bare after `component:`: no space, `#`, quote, or newline. */
export function isSafeReference(reference: string): boolean {
  return SAFE_REFERENCE.test(reference);
}

function formatScalar(value: Scalar): string {
  return typeof value === 'string' ? JSON.stringify(cleanText(value, Number.POSITIVE_INFINITY)) : String(value);
}

function formatValue(value: InputValue): string {
  return Array.isArray(value) ? `[${value.map(formatScalar).join(', ')}]` : formatScalar(value);
}

function formatKey(name: string): string {
  return BARE_KEY.test(name) && !RESERVED_KEY.test(name) ? name : JSON.stringify(cleanName(name));
}

export function formatIncludeEntry(reference: string, inputs: ReadonlyArray<{ name: string; value: InputValue }>): string {
  const lines = inputs.map(({ name, value }) => `      ${formatKey(name)}: ${formatValue(value)}`);
  return [`  - component: ${reference}`, ...(lines.length > 0 ? ['    inputs:', ...lines] : [])].join('\n');
}

export function formatIncludeBlock(entry: string): string {
  return `include:\n${entry}\n`;
}

/**
 * Check the value an include passes to an input against what the input accepts, the way GitLab does when it creates
 * the pipeline (`Ci::Inputs` in GitLab's source). Where the two could read a value differently, the value passes: a
 * finding here must mean GitLab rejects it.
 *
 * GitLab checks the text as written, before it expands CI/CD variables, so `$REGION` is not a match for an option.
 */

import type { ComponentParameter } from '../../types/git-component';
import { closestInput } from './closestInputs';
import { matchesPattern } from './patternMatch';

type Scalar = string | number | boolean;

export interface InputValueProblem {
  reason: 'type' | 'options' | 'regex';
  /** What the input accepts, to follow "'env' ". */
  expected: string;
  /** The one accepted value that is clearly what was meant. */
  suggestion?: Scalar;
}

const MAX_LISTED_OPTIONS = 8;
/** What GitLab's YAML parser reads as a boolean (YAML 1.1). Ours leaves `yes` and `on` as text. */
const TRUE_WORDS = new Set(['true', 'yes', 'on']);
const FALSE_WORDS = new Set(['false', 'no', 'off']);

const MAX_SHOWN_LENGTH = 80;
const shortened = (text: string): string => (text.length > MAX_SHOWN_LENGTH ? `${text.slice(0, MAX_SHOWN_LENGTH - 1)}…` : text);

const isScalar = (value: unknown): value is Scalar =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';

/**
 * Bare text GitLab's YAML parser may read as a number, a date or a symbol, and ours as something else: `1_000`, `0755`,
 * `0x1F`, `1e3`, `+5`, `1:30`, `2024-1-2`, `:name`.
 */
function isReadDifferently(text: string): boolean {
  return /^[-+]?(\d[\d,]*_[\d_,.]*|\d+,[\d_,.]*|0\d+|0[xob][\da-f_,]+|[\d.]+e[-+]?\d+|\d[\d_]*(:[0-5]?\d)+(\.\d*)?|\.\d+|\d+\.)$/i.test(text) ||
    /^(\+\d|:|\d{4}-\d{1,2}-\d{1,2})/.test(text);
}

function booleanOf(value: unknown): boolean | undefined {
  const word = String(value).trim().toLowerCase();
  if (TRUE_WORDS.has(word)) return true;
  return FALSE_WORDS.has(word) ? false : undefined;
}

function sameNumber(a: Scalar, b: Scalar): boolean {
  const isNumeric = (value: Scalar) => typeof value !== 'boolean' && String(value).trim() !== '' && Number.isFinite(Number(value));
  return isNumeric(a) && isNumeric(b) && Number(a) === Number(b);
}

/** Whether two scalars could be the same value to GitLab. `1.10` and `1.1` are one number, `yes` and `true` one boolean. */
function couldBeSame(a: Scalar, b: Scalar): boolean {
  if (String(a) === String(b) || sameNumber(a, b)) return true;
  const boolean = booleanOf(a);
  return boolean !== undefined && boolean === booleanOf(b);
}

function isJsonArray(text: string): boolean {
  try {
    return Array.isArray(JSON.parse(text));
  } catch {
    return false;
  }
}

/** Whether GitLab takes `value` as the input's type. A `string` input takes anything; quoted JSON counts as its value. */
function hasType(value: unknown, type: string): boolean {
  switch (type) {
    case 'number':
      // Ruby reads more number forms than we do (`1_000`, `0o17`), so any text that starts like a number passes.
      return typeof value === 'number' || (typeof value === 'string' && /^\s*[-+.\d]/.test(value));
    case 'boolean':
      return booleanOf(value) !== undefined;
    case 'array':
      return Array.isArray(value) || (typeof value === 'string' && isJsonArray(value));
    default:
      return true;
  }
}

/** The texts GitLab may turn a scalar into before it matches the pattern. */
function textsOf(value: string | number): string[] {
  // `1.0` reaches us as the number 1, so try both ways it could have been written.
  if (typeof value === 'number') return [String(value), `${value}.0`];
  const boolean = booleanOf(value);
  return boolean === undefined ? [value] : [value, String(boolean)];
}

function matchesRegex(value: unknown, regex: string): boolean {
  if (typeof value !== 'string' && typeof value !== 'number') return true;
  return textsOf(value).some((text) => matchesPattern(regex, text));
}

function describeOptions(options: readonly Scalar[]): string {
  const listed = options.slice(0, MAX_LISTED_OPTIONS).map((option) => shortened(String(option))).join(', ');
  return options.length > MAX_LISTED_OPTIONS ? `${listed}, or ${options.length - MAX_LISTED_OPTIONS} more` : listed;
}

/**
 * The option that is clearly meant, when it is safe to write in place of `value`. Not for numbers or versions, where a
 * near miss says nothing, nor for text that YAML would read as something else without quotes.
 */
function closestOption(value: unknown, options: readonly Scalar[]): Scalar | undefined {
  if (typeof value !== 'string') return undefined;
  const closest = closestInput(value, options.map(String));
  const option = options.find((candidate) => String(candidate) === closest);
  if (closest === undefined || option === undefined) return undefined;

  const digits = (text: string) => text.replace(/\D/g, '');
  const isSafe = /^[\w./@ -]+$/.test(closest) && /[a-z]/i.test(closest) && digits(closest) === digits(value) && !isReadDifferently(closest);
  return isSafe && (typeof option === 'boolean' || booleanOf(option) === undefined) ? option : undefined;
}

/**
 * The first reason GitLab would reject `value` for `parameter`, or `undefined`.
 *
 * Passes over a value that is empty (still being typed, or left to the default) and one holding `$[[ … ]]`, which is
 * filled in before GitLab checks it.
 *
 * @param written - The value as the document writes it, quotes included, when known.
 */
export function findInputValueProblem(parameter: ComponentParameter, value: unknown, written?: string): InputValueProblem | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  if (isReadDifferently(written ?? (typeof value === 'string' ? value : ''))) return undefined;
  if (typeof value === 'string' && value.includes('$[[')) return undefined;

  const type = parameter.type || 'string';
  if (!hasType(value, type)) {
    const suggestion = type === 'boolean' ? closestOption(value, [true, false]) : undefined;
    const expected = type === 'boolean' ? 'must be true or false' : `must be ${type === 'array' ? 'a list' : 'a number'}`;
    return { reason: 'type', expected, ...(suggestion !== undefined ? { suggestion } : {}) };
  }

  const options = parameter.options;
  if (options?.length && !options.some((option) => isReadDifferently(String(option)))) {
    const allowed = (item: unknown) => !isScalar(item) || String(item).includes('$[[') || options.some((option) => couldBeSame(option, item));
    // A list written as quoted JSON, or given to a `string` input, is left alone.
    const items = Array.isArray(value) ? (type === 'array' ? value : []) : type === 'array' ? [] : [value];
    if (!items.every(allowed)) {
      const suggestion = Array.isArray(value) ? undefined : closestOption(value, options);
      const lead = type === 'array' ? 'only takes' : 'must be one of';
      return { reason: 'options', expected: `${lead}: ${describeOptions(options)}`, ...(suggestion !== undefined ? { suggestion } : {}) };
    }
  }

  if (type === 'string' && parameter.regex !== undefined && !matchesRegex(value, parameter.regex)) {
    return { reason: 'regex', expected: `must match ${shortened(parameter.regex)}` };
  }
  return undefined;
}

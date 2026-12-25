/**
 * Read the `spec.inputs` of a GitLab component template as `ComponentParameter[]`. Remote templates and local includes
 * both read their inputs through here, so the two agree on every input.
 *
 * The text is loaded twice: with the core schema for typed values (`false`, `8080`, `[a, b]`), and with the failsafe
 * schema, where every scalar stays the text it was written as. A `string` input takes its values from the second (see
 * {@link stringDefault}). Both loads apply `<<` merge keys, as GitLab (Ruby's Psych) does.
 *
 * Uses js-yaml rather than the `yaml` package, which is kept out of the activation bundle (`scripts/bundleBoundary.js`).
 */

import * as yaml from 'js-yaml';
import { isParameterDefault } from './parameterDefaultShape';
import {
  countYamlAliases,
  GITLAB_CI_LITERAL_SCHEMA,
  GITLAB_CI_SCHEMA,
  isYamlNode,
  MAX_YAML_ALIASES,
  type YamlNode,
} from '../utils/yamlParser';
import type { ComponentParameter, ParameterDefault } from '../types/git-component';

type OptionValue = string | number | boolean;

export type SpecReadResult =
  /** The text isn't valid YAML, or holds more than {@link MAX_YAML_ALIASES} aliases. */
  | { kind: 'invalid'; reason: string }
  /** No document declares `spec`. */
  | { kind: 'no-spec' }
  /** `inputs` is `null` when the spec declares no `inputs` mapping; `description` is its `spec:description`. */
  | { kind: 'spec'; inputs: ComponentParameter[] | null; description?: string };

function isOptionList(value: unknown): value is OptionValue[] {
  return (
    Array.isArray(value) &&
    value.every((v) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')
  );
}

function inputsOf(doc: unknown): YamlNode | undefined {
  if (!isYamlNode(doc) || !isYamlNode(doc.spec)) return undefined;
  return isYamlNode(doc.spec.inputs) ? doc.spec.inputs : undefined;
}

function descriptionOf(doc: unknown): string | undefined {
  if (!isYamlNode(doc) || !isYamlNode(doc.spec)) return undefined;
  return typeof doc.spec.description === 'string' ? doc.spec.description : undefined;
}

/**
 * The default of a `string` input. GitLab resolves an untyped or `type: string` input as StringInput and coerces its
 * default with `to_s`, so a scalar is the text as written (`0755`, `1.0` and `1e5` are not renumbered) and an empty or
 * `~` default is `''`.
 */
function stringDefault(typed: unknown, literal: unknown): ParameterDefault | undefined {
  if (typed === null || typed === undefined) return '';
  if (Array.isArray(typed)) return isParameterDefault(typed) ? typed : undefined;
  return typeof literal === 'string' ? literal : undefined;
}

/**
 * The default of a non-`string` input, as YAML types it. An empty `default:` is an explicit empty string, which keeps
 * the input optional.
 */
function typedDefault(typed: unknown): ParameterDefault | undefined {
  if (typed === null) return '';
  return isParameterDefault(typed) ? typed : undefined;
}

/** Whether any of an input's `rules:` sets a default. GitLab then treats the input as optional, whichever rule applies. */
function hasRuleDefault(rules: unknown): boolean {
  return Array.isArray(rules) && rules.some((rule) => isYamlNode(rule) && 'default' in rule);
}

/**
 * Every option an input can accept. With `rules:`, the first matching rule picks the list and a rule without one falls
 * back to the input's own. We don't evaluate `if:`, so this joins the lists, and returns `undefined` when some case
 * leaves the input open to any value.
 */
function allowedOptions(definition: YamlNode): OptionValue[] | undefined {
  const own = isOptionList(definition.options) ? definition.options : undefined;
  if (!Array.isArray(definition.rules)) return own;

  const rules = definition.rules.filter(isYamlNode);
  const catchAll = rules.findIndex((rule) => !('if' in rule));
  const reachable = catchAll === -1 ? rules : rules.slice(0, catchAll + 1);
  // A set, so rules sharing one long list add it once.
  const lists = new Set(reachable.map((rule) => (isOptionList(rule.options) ? rule.options : own)));
  if (catchAll === -1) lists.add(own);
  return lists.has(undefined) ? undefined : [...new Set([...lists].flatMap((list) => list ?? []))];
}

function mapInputs(typedInputs: YamlNode, literalInputs: YamlNode | undefined): ComponentParameter[] {
  return Object.entries(typedInputs).map(([name, rawDefinition]) => {
    const definition = isYamlNode(rawDefinition) ? rawDefinition : {};
    const literal = literalInputs && isYamlNode(literalInputs[name]) ? literalInputs[name] : {};
    const type = typeof definition.type === 'string' ? definition.type : 'string';
    const hasDefault = 'default' in definition;

    // Options are typed like the default, so a default naming an option compares equal to it.
    const options = allowedOptions(type === 'string' ? literal : definition);
    let defaultValue: ParameterDefault | undefined;
    if (hasDefault) {
      defaultValue = type === 'string' ? stringDefault(definition.default, literal.default) : typedDefault(definition.default);
    }

    return {
      name,
      description: typeof definition.description === 'string' ? definition.description : `Parameter: ${name}`,
      required: !hasDefault && !hasRuleDefault(definition.rules),
      type,
      default: defaultValue,
      options,
      ...(typeof literal.regex === 'string' ? { regex: literal.regex } : {}),
    };
  });
}

/**
 * Find the first document in `text` that declares `spec`, and read its inputs. An input with no `default:` key, on
 * itself or on any of its `rules:`, is required, as GitLab treats it.
 *
 * @param text - YAML text holding one or more documents.
 */
export function readSpecInputs(text: string): SpecReadResult {
  const aliasCount = countYamlAliases(text);
  if (aliasCount > MAX_YAML_ALIASES) {
    return { kind: 'invalid', reason: `${aliasCount} YAML aliases, over the limit of ${MAX_YAML_ALIASES}` };
  }

  let typedDocs: unknown[];
  let literalDocs: unknown[];
  try {
    typedDocs = yaml.loadAll(text, { schema: GITLAB_CI_SCHEMA });
    literalDocs = yaml.loadAll(text, { schema: GITLAB_CI_LITERAL_SCHEMA });
  } catch (error) {
    return { kind: 'invalid', reason: error instanceof Error ? error.message : String(error) };
  }

  const index = typedDocs.findIndex((d) => isYamlNode(d) && 'spec' in d);
  if (index === -1) return { kind: 'no-spec' };

  const description = descriptionOf(typedDocs[index]);
  const typedInputs = inputsOf(typedDocs[index]);
  return {
    kind: 'spec',
    inputs: typedInputs ? mapInputs(typedInputs, inputsOf(literalDocs[index])) : null,
    ...(description !== undefined ? { description } : {}),
  };
}

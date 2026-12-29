/**
 * Validation of `include: - local:` entries, plus the unknown-input range logic it shares with component includes.
 */

import { Logger } from '../../utils/logger';
import { isUnsupportedLocalPath } from '../../providers/localIncludeParser';
import { providedInputsOf, type LocalInclude } from '../../utils/includeMatcher';
import type { ComponentParameter } from '../../types/git-component';
import { closestInput } from './closestInputs';
import { wholeLineRange, type FindingRange } from './findings';
import { findLineForComponent, findLineForInput, inputKeyColumn } from './includeLines';
import { validateInputValues } from './validateInputValues';
import type { ValidationPass } from './validateIncludes';

const logger = Logger.getInstance();

/**
 * Place an unknown-input finding: on the input's own line, covering only the input name when it can be found there,
 * else the whole line (`isExact` is false). Returns `null` (and records nothing) when the same input was already reported on that line.
 *
 * @param dedupScope The component URL or local path, so one input name can be reported once per include target.
 */
export function unknownInputRange(
  pass: ValidationPass,
  includeIndex: number,
  providedInput: string,
  dedupScope: string
): { range: FindingRange; isExact: boolean } | null {
  const line = findLineForInput(pass.documentLines, pass.includes, includeIndex, providedInput);

  // Create a unique key to prevent duplicate diagnostics for the same input
  const key = `unknown-input-${line}-${providedInput}-${dedupScope}`;
  if (pass.findingKeys.has(key)) {
    logger.debug(`[ValidationProvider] Skipping duplicate diagnostic for input '${providedInput}' at line ${line}`, 'ValidationProvider');
    return null;
  }
  pass.findingKeys.add(key);

  // A precise range covers only the input name, not the entire line
  const lineText = pass.documentLines[line];
  const inputIndex = inputKeyColumn(lineText, providedInput);
  if (inputIndex === -1) {
    // Fallback to entire line if we can't find the input
    return { range: wholeLineRange(pass.documentLines, line), isExact: false };
  }
  return { range: { line, startCol: inputIndex, endCol: inputIndex + providedInput.length }, isExact: true };
}

/** Names of the declared inputs the include doesn't set yet. */
export function unusedInputsOf(declared: readonly ComponentParameter[], provided: Record<string, unknown>): string[] {
  return declared.map((input) => input.name).filter((name) => !Object.prototype.hasOwnProperty.call(provided, name));
}

/** Names the include sets that aren't declared inputs. */
export function unknownInputsOf(declared: readonly ComponentParameter[], provided: Record<string, unknown>): string[] {
  return Object.keys(provided).filter((name) => !declared.some((input) => input.name === name));
}

/**
 * Validate a single `include: - local:` entry. Resolves the target file relative to the repository, parses its
 * `spec.inputs` block, and reports findings for unknown inputs, missing required inputs, and unresolvable file paths.
 * Returns silently when the resolved file has no `spec.inputs` (it's a plain include, not a parameterised template).
 * Never rejects — resolution or parse failures surface as warning findings, not exceptions.
 */
export async function validateLocalInclude(
  pass: ValidationPass,
  include: LocalInclude,
  includeIndex: number
): Promise<void> {
  const { input, includes, documentLines, findings } = pass;
  const localPath = include.local;
  logger.debug(`[ValidationProvider] Processing local include: ${localPath}`, 'ValidationProvider');

  if (isUnsupportedLocalPath(localPath)) {
    // Globs and `../` paths are intentionally not handled; skip without diagnostics.
    return;
  }

  const outcome = await input.resolveLocalInclude(localPath);
  if (outcome.kind === 'unreadable') {
    const line = findLineForComponent(documentLines, includes, includeIndex);
    findings.push({
      code: 'local-include-not-found',
      severity: 'warning',
      message: `Unable to resolve local include '${localPath}'. File not found or unreadable.`,
      file: input.file,
      range: wholeLineRange(documentLines, line),
    });
    return;
  }

  // `skipped` (glob/`..`/no root) and `no-spec` (a valid plain include with no `spec:` block) both have no
  // inputs to validate — leave them alone rather than reporting a spurious not-found.
  if (outcome.kind !== 'component') {
    logger.debug(`[ValidationProvider] Local include not a parameterised template (${outcome.kind}), skipping: ${localPath}`, 'ValidationProvider');
    return;
  }
  const component = outcome.component;

  if (!component.parameters || component.parameters.length === 0) {
    logger.debug(`[ValidationProvider] Local include has no spec.inputs, skipping input validation: ${localPath}`, 'ValidationProvider');
    return;
  }

  const providedInputs = providedInputsOf(include);
  if (!providedInputs) return;
  const componentInputs: ComponentParameter[] = component.parameters;

  const unusedInputs = unusedInputsOf(componentInputs, providedInputs);
  const unknownInputs = unknownInputsOf(componentInputs, providedInputs);
  for (const providedInput of unknownInputs) {
    const placed = unknownInputRange(pass, includeIndex, providedInput, localPath);
    if (!placed) continue;
    const suggestion = closestInput(providedInput, unusedInputs);

    findings.push({
      code: 'unknown-input',
      severity: 'warning',
      message: `Unknown input '${providedInput}' for local include '${component.name}'.${suggestion ? ` Did you mean '${suggestion}'?` : ''}`,
      file: input.file,
      range: placed.range,
      metadata: {
        code: 'unknown-input',
        includeIndex,
        componentName: component.name,
        componentUrl: localPath,
        isLocalInclude: true,
        unknownInput: providedInput,
        availableInputs: componentInputs.map(p => p.name),
        unusedInputs,
        unknownInputs,
        componentInputs,
        currentInputOnly: true,
        ...(suggestion && placed.isExact ? { suggestion } : {}),
      },
    });
  }

  validateInputValues(pass, include, includeIndex, providedInputs, { name: component.name, url: localPath, parameters: componentInputs });

  for (const componentInput of componentInputs) {
    if (componentInput.required && !Object.prototype.hasOwnProperty.call(providedInputs, componentInput.name)) {
      const line = findLineForComponent(documentLines, includes, includeIndex);
      findings.push({
        code: 'missing-required-input',
        severity: 'error',
        message: `Missing required input '${componentInput.name}' for local include '${component.name}'.`,
        file: input.file,
        range: wholeLineRange(documentLines, line),
        metadata: {
          code: 'missing-required-input',
          includeIndex,
          componentName: component.name,
          componentUrl: localPath,
          isLocalInclude: true,
          missingInput: componentInput.name,
          inputDescription: componentInput.description,
          inputType: componentInput.type,
          inputDefault: componentInput.default,
          providedInputs: Object.keys(providedInputs),
        },
      });
    }
  }
}

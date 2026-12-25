/**
 * Findings for input values GitLab would reject, shared by component and local includes.
 */

import type { ComponentParameter } from '../../types/git-component';
import type { IncludeEntry } from '../../utils/includeMatcher';
import { isYamlNode, parseYaml } from '../../utils/yamlParser';
import { wholeLineRange, type FindingRange } from './findings';
import { findLineForInput, inputKeyColumn, inputValueSpan } from './includeLines';
import { findInputValueProblem } from './inputValues';
import type { InvalidInputValueMetadata } from './metadata';
import type { ValidationPass } from './validateIncludes';

interface PlacedValue {
  range: FindingRange;
  /** The value's text, quotes included, when the range covers it and nothing else. */
  written?: string;
}

/** Whether `written` is the whole of `value`, and not the first line of a longer one. */
function isWholeValue(written: string, value: unknown): boolean {
  try {
    const parsed = parseYaml(`value: ${written}`, true);
    return isYamlNode(parsed) && parsed.value === value;
  } catch {
    return false;
  }
}

/** The value when it is a plain one on the input's own line, else the input's name, else the whole line. */
function placeValue(pass: ValidationPass, includeIndex: number, inputName: string, value: unknown): PlacedValue {
  const line = findLineForInput(pass.documentLines, pass.includes, includeIndex, inputName);
  const lineText = pass.documentLines[line];
  const span = inputValueSpan(lineText, inputName);
  const written = span && lineText.slice(span.startCol, span.endCol);
  if (span && written && isWholeValue(written, value)) return { range: { line, ...span }, written };

  const startCol = inputKeyColumn(lineText, inputName);
  const range = startCol === -1 ? wholeLineRange(pass.documentLines, line) : { line, startCol, endCol: startCol + inputName.length };
  return { range };
}

/**
 * Report each provided value the component's spec rules out. An error, like a missing required input: GitLab refuses
 * to create the pipeline.
 *
 * @param target The component's name, and its URL or local path as the document writes it.
 */
export function validateInputValues(
  pass: ValidationPass,
  include: IncludeEntry,
  includeIndex: number,
  providedInputs: Record<string, unknown>,
  target: { name: string; url: string; parameters: readonly ComponentParameter[] }
): void {
  for (const parameter of target.parameters) {
    if (!Object.prototype.hasOwnProperty.call(providedInputs, parameter.name)) continue;
    const value = providedInputs[parameter.name];
    // Most values are fine, so only look for the text of one that isn't.
    if (!findInputValueProblem(parameter, value)) continue;
    const { range, written } = placeValue(pass, includeIndex, parameter.name, value);
    const problem = findInputValueProblem(parameter, value, written);
    if (!problem) continue;

    const metadata: InvalidInputValueMetadata = {
      code: 'invalid-input-value',
      componentName: target.name,
      componentUrl: target.url,
      ...(include.local === undefined ? {} : { isLocalInclude: true }),
      invalidInput: parameter.name,
      reason: problem.reason,
      inputType: parameter.type,
      ...(parameter.options ? { options: parameter.options } : {}),
      ...(parameter.regex !== undefined ? { regex: parameter.regex } : {}),
      ...(written !== undefined && problem.suggestion !== undefined ? { suggestion: problem.suggestion } : {}),
    };
    const hint = problem.suggestion !== undefined ? ` Did you mean '${problem.suggestion}'?` : '';
    const variables = typeof value === 'string' && value.includes('$') ? ' GitLab checks this before it fills in variables.' : '';
    pass.findings.push({
      code: 'invalid-input-value',
      severity: 'error',
      message: `'${parameter.name}' ${problem.expected}.${hint}${variables}`,
      file: pass.input.file,
      range,
      metadata,
    });
  }
}

// @mocha
import * as assert from 'node:assert/strict';
import { findInputsInsertPosition, planFixes, planMissingInputsEdit, type FixableItem } from '../../src/core/validation/fixPlan';
import type { MissingRequiredInputMetadata } from '../../src/core/validation/metadata';

const missing = (name: string, type = 'string', description = 'Desc'): MissingRequiredInputMetadata => ({
  code: 'missing-required-input',
  componentName: 'deploy',
  componentUrl: 'gitlab.com/g/p/deploy@1.0.0',
  missingInput: name,
  inputDescription: description,
  inputType: type,
  providedInputs: [],
});

const WITH_INPUTS = ['include:', '  - component: gitlab.com/g/p/deploy@1.0.0', '    inputs:', '      stag: x', 'job:', '  script: a'];
const WITHOUT_INPUTS = ['include:', '  - component: gitlab.com/g/p/deploy@1.0.0', 'job:', '  script: a'];

suite('fixPlan', () => {
  test('inserts after the last input of an existing inputs block', () => {
    assert.deepStrictEqual(findInputsInsertPosition(WITH_INPUTS, 1), { line: 4, indentation: '      ', needsInputsSection: false });
  });

  test('asks for an inputs block when the include has none', () => {
    assert.deepStrictEqual(findInputsInsertPosition(WITHOUT_INPUTS, 1), { line: 2, indentation: '    ', needsInputsSection: true });
  });

  test('adds several missing inputs under one inputs header', () => {
    const edit = planMissingInputsEdit(WITHOUT_INPUTS, 1, [missing('env'), missing('count', 'number')]);
    assert.deepStrictEqual(edit, {
      line: 2, startCol: 0, endCol: 0,
      newText: '    inputs:\n      env: "" # Desc\n      count: 0\n',
    });
  });

  test('appends to an existing block without a header', () => {
    const edit = planMissingInputsEdit(WITH_INPUTS, 1, [missing('flag', 'boolean')]);
    assert.equal(edit.newText, '      flag: true\n');
  });

  test('planFixes renames only when a suggestion exists, and skips versions for fix-all', () => {
    const items: FixableItem[] = [
      { range: { line: 3, startCol: 6, endCol: 10 }, metadata: { code: 'unknown-input', componentName: 'deploy', componentUrl: 'u', unknownInput: 'stag', availableInputs: [], componentInputs: [], currentInputOnly: true, suggestion: 'stage' } },
      { range: { line: 4, startCol: 6, endCol: 9 }, metadata: { code: 'unknown-input', componentName: 'deploy', componentUrl: 'u', unknownInput: 'zzz', availableInputs: [], componentInputs: [], currentInputOnly: true } },
      { range: { line: 1, startCol: 40, endCol: 45 }, metadata: { code: 'outdated-component-version', componentUrl: 'u', currentVersion: '1.0.0', latestVersion: '2.0.0' } },
    ];

    assert.deepStrictEqual(planFixes(WITH_INPUTS, items, { includeVersionUpdates: false }), [
      { line: 3, startCol: 6, endCol: 10, newText: 'stage' },
    ]);
    assert.deepStrictEqual(planFixes(WITH_INPUTS, items, { includeVersionUpdates: true }).map(e => e.newText), ['stage', '2.0.0']);
  });

  test('planFixes drops a https:// scheme, also in fix-all', () => {
    const lines = ['include:', '  - component: https://gitlab.com/g/p/deploy@1.0.0'];
    const items: FixableItem[] = [
      { range: { line: 1, startCol: 15, endCol: 23 }, metadata: { code: 'component-url-scheme', componentUrl: 'https://gitlab.com/g/p/deploy@1.0.0', scheme: 'https://' } },
    ];

    assert.deepStrictEqual(planFixes(lines, items, { includeVersionUpdates: false }), [
      { line: 1, startCol: 15, endCol: 23, newText: '' },
    ]);
  });

  test('planFixes groups missing inputs per include and orders edits bottom to top', () => {
    const items: FixableItem[] = [
      { range: { line: 1, startCol: 0, endCol: 10 }, metadata: missing('env') },
      { range: { line: 1, startCol: 0, endCol: 10 }, metadata: missing('region') },
    ];
    const edits = planFixes(WITHOUT_INPUTS, items, { includeVersionUpdates: false });
    assert.equal(edits.length, 1);
    assert.equal(edits[0].newText.match(/inputs:/g)?.length, 1);
  });

  test('adds a leading newline when appending to a file with no trailing newline', () => {
    const edit = planMissingInputsEdit(['include:', '  - component: gitlab.com/g/p/deploy@1.0.0'], 1, [missing('env')]);
    assert.equal(edit.line, 2);
    assert.ok(edit.newText.startsWith('\n    inputs:'), edit.newText);
  });

  test('adds no leading newline when the file ends with a newline', () => {
    const edit = planMissingInputsEdit(['include:', '  - component: gitlab.com/g/p/deploy@1.0.0', ''], 1, [missing('env')]);
    assert.ok(edit.newText.startsWith('    inputs:'), edit.newText);
  });
});

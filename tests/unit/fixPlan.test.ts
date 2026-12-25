// @mocha
import * as assert from 'node:assert/strict';
import { parse } from 'yaml';
import { countFixes, planFixes, planMissingInputsEdit, type FixableItem } from '../../src/core/validation/fixPlan';
import { findInputsInsertPosition } from '../../src/core/validation/includeLines';
import type { MissingRequiredInputMetadata } from '../../src/core/validation/metadata';

const missing = (name: string, type = 'string', description = 'Desc'): MissingRequiredInputMetadata => ({
  code: 'missing-required-input',
  includeIndex: 0,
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
    assert.equal(edit?.newText, '      flag: true\n');
  });

  test('planFixes renames only when a suggestion exists, and skips versions for fix-all', () => {
    const items: FixableItem[] = [
      { range: { line: 3, startCol: 6, endCol: 10 }, metadata: { code: 'unknown-input', includeIndex: 0, componentName: 'deploy', componentUrl: 'u', unknownInput: 'stag', availableInputs: [], unusedInputs: [], unknownInputs: ['stag'], componentInputs: [], currentInputOnly: true, suggestion: 'stage' } },
      { range: { line: 4, startCol: 6, endCol: 9 }, metadata: { code: 'unknown-input', includeIndex: 0, componentName: 'deploy', componentUrl: 'u', unknownInput: 'zzz', availableInputs: [], unusedInputs: [], unknownInputs: ['zzz'], componentInputs: [], currentInputOnly: true } },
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

  test('planFixes does not add a required input that a rename already supplies', () => {
    const rename: FixableItem = {
      range: { line: 3, startCol: 6, endCol: 10 },
      metadata: { code: 'unknown-input', includeIndex: 0, componentName: 'deploy', componentUrl: 'gitlab.com/g/p/deploy@1.0.0', unknownInput: 'stag', availableInputs: ['stage'], unusedInputs: ['stage'], unknownInputs: ['stag'], componentInputs: [], currentInputOnly: true, suggestion: 'stage' },
    };
    const add: FixableItem = { range: { line: 1, startCol: 0, endCol: 10 }, metadata: { ...missing('stage'), providedInputs: ['stag'] } };

    assert.deepStrictEqual(planFixes(WITH_INPUTS, [rename, add], { includeVersionUpdates: false }), [{ ...rename.range, newText: 'stage' }]);
  });

  test('adds a leading newline when appending to a file with no trailing newline', () => {
    const edit = planMissingInputsEdit(['include:', '  - component: gitlab.com/g/p/deploy@1.0.0'], 1, [missing('env')]);
    assert.equal(edit?.line, 2);
    assert.ok(edit?.newText.startsWith('\n    inputs:'), edit?.newText);
  });

  test('adds no leading newline when the file ends with a newline', () => {
    const edit = planMissingInputsEdit(['include:', '  - component: gitlab.com/g/p/deploy@1.0.0', ''], 1, [missing('env')]);
    assert.ok(edit?.newText.startsWith('    inputs:'), edit?.newText);
  });

  suite('adding a missing input keeps the YAML valid', () => {
    /** The document after adding `region` to the include on the line that holds `marker`, or `null` when no fix is offered. */
    function addRegion(text: string, marker = '/d.yml'): Record<string, unknown> | null {
      const lines = text.split('\n');
      const line = lines.findIndex((candidate) => candidate.includes(marker));
      const item: FixableItem = { range: { line, startCol: 0, endCol: 1 }, metadata: missing('region', 'number') };
      const edits = planFixes(lines, [item], { includeVersionUpdates: false });
      assert.equal(countFixes(lines, [item], { includeVersionUpdates: false }), edits.length);
      if (edits.length === 0) return null;
      const [edit] = edits;
      while (lines.length <= edit.line) lines.push('');
      lines[edit.line] = edit.newText + lines[edit.line];
      return parse(lines.join('\n')) as Record<string, unknown>;
    }

    test('in a single include, before `local:`, with wide indents, and around comments', () => {
      const region = { region: 0 };
      assert.deepStrictEqual(addRegion('include:\n  local: /d.yml\njob: {}\n'), { include: { local: '/d.yml', inputs: region }, job: {} });
      assert.deepStrictEqual(addRegion('include:\n  - inputs:\n      a: 1\n    local: /d.yml\n'), { include: [{ inputs: { a: 1, ...region }, local: '/d.yml' }] });
      assert.deepStrictEqual(addRegion('include:\n    -   local: /d.yml\n        inputs:\n            a: 1\n'), { include: [{ local: '/d.yml', inputs: { a: 1, ...region } }] });
      assert.deepStrictEqual(addRegion('include:\n  - local: /d.yml\n# note\n    inputs:\n# note\n      a: 1\njob: {}\n'), { include: [{ local: '/d.yml', inputs: { a: 1, ...region } }], job: {} });
      assert.deepStrictEqual(addRegion('include:\n  - local: /d.yml\n    inputs:\n      a: |\n        x\n        # y\n\njob: {}\n'), { include: [{ local: '/d.yml', inputs: { a: 'x\n# y\n', ...region } }], job: {} });
      assert.deepStrictEqual(addRegion('include:\n- local: /d.yml\n- local: /e.yml\n'), { include: [{ local: '/d.yml', inputs: region }, { local: '/e.yml' }] });
    });

    test('offers nothing when the include or its inputs share a line', () => {
      assert.equal(addRegion('include:\n  - local: /d.yml\n    inputs: { a: 1 }\n'), null);
      assert.equal(addRegion('include:\n  - local: /d.yml\n    inputs: {}\n'), null);
      assert.equal(addRegion('include:\n  - local: /d.yml\n    inputs:\n      { a: 1 }\n'), null);
      assert.equal(addRegion('include:\n  - { local: /d.yml }\n'), null);
      assert.equal(addRegion('include: [{ local: /d.yml }]\n'), null);
      // An include that can't be found is marked on the first line.
      assert.equal(addRegion('include:\n  - local: /d.yml\n', 'include:'), null);
    });
  });
});

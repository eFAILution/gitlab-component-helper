// @mocha
/**
 * Values an include passes, checked the way GitLab checks them (`Ci::Inputs` in GitLab's source). A finding must mean
 * GitLab rejects the value, so forms the two could read differently pass.
 */

import * as assert from 'node:assert/strict';
import { planFixes } from '../../src/core/validation/fixPlan';
import { inputValueSpan } from '../../src/core/validation/includeLines';
import { findInputValueProblem } from '../../src/core/validation/inputValues';
import { matchesPattern } from '../../src/core/validation/patternMatch';
import { splitDocumentLines } from '../../src/core/validation/findings';
import { validateIncludes } from '../../src/core/validation/validateIncludes';
import type { DiagnosticMetadata } from '../../src/core/validation/metadata';
import { toOutputFinding } from '../../src/mcp/tools/findingOutput';
import { readSpecInputs } from '../../src/parsers/specInputs';
import type { ComponentParameter } from '../../src/types/git-component';
import { resolverFor } from './support/fakeResolver';

const input = (fields: Partial<ComponentParameter>): ComponentParameter => ({
  name: 'env', description: '', required: false, type: 'string', ...fields,
});

const ENVIRONMENTS = input({ options: ['staging', 'production'] });
const SIZES = input({ type: 'number', options: [1, 2] });
const VERSION = input({ regex: '^v?\\d+\\.\\d+(\\.\\d+)?$' });

suite('findInputValueProblem', () => {
  const rejected: Array<[string, ComponentParameter, unknown, string]> = [
    ['a value outside the options', ENVIRONMENTS, 'banana', 'must be one of: staging, production'],
    ['a variable, which GitLab does not expand first', ENVIRONMENTS, '$TARGET', 'must be one of: staging, production'],
    ['a number outside the options', SIZES, 3, 'must be one of: 1, 2'],
    ['a list item outside the options', input({ type: 'array', options: ['a', 'b'] }), ['a', 'c'], 'only takes: a, b'],
    ['a value that misses the pattern', VERSION, 'latest', 'must match ^v?\\d+\\.\\d+(\\.\\d+)?$'],
    ['text for a number', input({ type: 'number' }), 'ten', 'must be a number'],
    ['a boolean for a number', input({ type: 'number' }), true, 'must be a number'],
    ['text for a boolean', input({ type: 'boolean' }), 'ture', 'must be true or false'],
    ['a number for a boolean', input({ type: 'boolean' }), 1, 'must be true or false'],
    ['text for a list', input({ type: 'array' }), 'a, b', 'must be a list'],
    ['a mapping for a list', input({ type: 'array' }), { a: 1 }, 'must be a list'],
  ];
  for (const [name, parameter, value, expected] of rejected) {
    test(`rejects ${name}`, () => {
      assert.equal(findInputValueProblem(parameter, value)?.expected, expected);
    });
  }

  const accepted: Array<[string, ComponentParameter, unknown]> = [
    ['an option', ENVIRONMENTS, 'staging'],
    ['an empty value, still being typed', ENVIRONMENTS, null],
    ['an empty string', ENVIRONMENTS, ''],
    ['a value filled in from another input', ENVIRONMENTS, '$[[ inputs.env ]]'],
    ['a number written another way', input({ options: ['1.10'] }), 1.1],
    ['`yes` where the option is true', input({ options: ['true'] }), 'yes'],
    ['a quoted number', input({ type: 'number' }), '8080'],
    ['a number form only Ruby reads', input({ type: 'number' }), '1_000'],
    ['a quoted boolean', input({ type: 'boolean' }), 'true'],
    ['`on` for a boolean', input({ type: 'boolean' }), 'on'],
    ['a list as quoted JSON', input({ type: 'array' }), '["a"]'],
    ['any type for a string', input({}), ['a']],
    ['an unquoted number that matches the pattern', VERSION, 1.1],
    ['a whole number that may have been written `1.0`', VERSION, 1],
    ['`yes` where the pattern wants true', input({ regex: '^(true|false)$' }), 'yes'],
    ['`1_000` where the option is 1000', input({ type: 'number', options: [1000] }), '1_000'],
    ['1000 where the option is `1_000`', input({ options: ['1_000', '2'] }), 1000],
    ['a number form where the pattern wants digits', input({ regex: '^\\d+$' }), '1_000'],
    ['text with a space only JavaScript calls a space', input({ regex: '^\\S+$' }), 'a\u00a0b'],
    ['a quoted boolean with a space', input({ type: 'boolean' }), ' true'],
    ['anything when the pattern only works in RE2', input({ regex: '\\Av\\d+\\z' }), 'latest'],
    ['anything when the pattern has a named class', input({ regex: '^[[:digit:]]+$' }), '42'],
  ];
  for (const [name, parameter, value] of accepted) {
    test(`accepts ${name}`, () => {
      assert.equal(findInputValueProblem(parameter, value), undefined);
    });
  }

  test('an octal number is only told apart by how it is written', () => {
    const mode = input({ options: ['493'] });
    assert.equal(findInputValueProblem(mode, 755, '0755'), undefined);
    assert.equal(findInputValueProblem(mode, 755, '755')?.reason, 'options');
  });

  const suggestions: Array<[ComponentParameter, unknown, unknown]> = [
    [ENVIRONMENTS, 'stagin', 'staging'],
    [input({ type: 'boolean' }), 'tru', true],
    [input({ options: ['on', 'off'] }), 'onn', undefined],
    [input({ type: 'number', options: [80, 443] }), 8, undefined],
    [input({ options: ['1.25', '1.30'] }), '1.26', undefined],
    [input({ options: ['node-18', 'node-20'] }), 'node-19', undefined],
    [input({ options: ['node-18', 'node-20'] }), 'nod-18', 'node-18'],
    [input({ options: ['a\nb'] }), 'a\nc', undefined],
  ];
  for (const [parameter, value, suggestion] of suggestions) {
    test(`for ${JSON.stringify(value)} suggests ${suggestion ?? 'nothing'}`, () => {
      const problem = findInputValueProblem(parameter, value);
      assert.ok(problem);
      assert.equal(problem.suggestion, suggestion);
    });
  }

  test('gives up on a pattern that runs away', () => {
    const started = Date.now();
    assert.equal(matchesPattern('^(a+)+$', `${'a'.repeat(60)}!`), true);
    assert.ok(Date.now() - started < 1000);
  });
});

suite('readSpecInputs: allowed values', () => {
  const read = (definition: string): ComponentParameter => {
    const result = readSpecInputs(`spec:\n  inputs:\n    size:\n${definition}`);
    assert.ok(result.kind === 'spec' && result.inputs);
    return result.inputs[0];
  };

  test('joins the options of every rule that can apply', () => {
    assert.deepEqual(read(`      rules:
        - if: $[[ inputs.cloud ]] == "aws"
          options: [small, large]
        - options: [small, tiny]
        - options: [never reached]
`).options, ['small', 'large', 'tiny']);
  });

  test('leaves options open when no rule might match', () => {
    assert.equal(read(`      rules:
        - if: $[[ inputs.cloud ]] == "aws"
          options: [small, large]
`).options, undefined);
  });

  test("falls back to the input's own options", () => {
    assert.deepEqual(read(`      options: [medium]
      rules:
        - if: $[[ inputs.cloud ]] == "aws"
          options: [small]
        - default: medium
`).options, ['small', 'medium']);
  });

  test('many rules sharing one long list stay cheap', () => {
    const options = Array.from({ length: 4000 }, (_, index) => `o${index}`).join(', ');
    const rules = Array(4000).fill('        - if: x').join('\n');
    const started = Date.now();

    assert.equal(read(`      options: [${options}]\n      rules:\n${rules}\n`).options?.length, 4000);
    assert.ok(Date.now() - started < 2000);
  });

  test('keeps the pattern as written', () => {
    assert.equal(read(`      regex: ^\\d+$\n`).regex, '^\\d+$');
  });
});

suite('inputValueSpan', () => {
  const covered = (line: string): string | null => {
    const span = inputValueSpan(line, 'env');
    return span && line.slice(span.startCol, span.endCol);
  };
  const cases: Array<[string, string | null]> = [
    ['  env: prod', 'prod'],
    ['  env:   prod # note', 'prod'],
    ['  "env": prod', 'prod'],
    ['  env: "a # b" # note', '"a # b"'],
    ["  env: 'it''s'", "'it''s'"],
    ['  env: a:b', 'a:b'],
    ['  env:', null],
    ['  env: # note', null],
    ['  env: [a, b]', null],
    ['  env: |', null],
    ['  env: *shared', null],
    ['  environment: prod', null],
  ];
  for (const [line, value] of cases) {
    test(`${line.trim()} covers ${value ?? 'nothing'}`, () => {
      assert.equal(covered(line), value);
    });
  }
});

suite('validateIncludes: input values', () => {
  const PARAMETERS = [ENVIRONMENTS, input({ name: 'debug', type: 'boolean' }), input({ name: 'tags', type: 'array', options: ['linux'] })];
  const validate = (text: string) => validateIncludes({
    text,
    file: '/repo/.gitlab-ci.yml',
    resolveReference: resolverFor({ kind: 'no-context' }),
    components: { findCached: async () => ({ name: 'deploy', parameters: PARAMETERS }), fetch: async () => null },
    resolveLocalInclude: async () => ({ kind: 'component', component: { name: 'deploy.yml', parameters: PARAMETERS } }),
  });
  const documentWith = (include: string, ...inputs: string[]) =>
    ['include:', `  - ${include}`, '    inputs:', ...inputs.map((line) => `      ${line}`), ''].join('\n');
  const COMPONENT = 'component: gitlab.com/group/proj/deploy@1.0.0';

  test('reports the value on its own columns, with the closest option as a fix', async () => {
    const text = documentWith(COMPONENT, 'env: prodction # soon', 'debug: "tru"');
    const findings = await validate(text);

    assert.deepEqual(findings.map(({ code, severity, message, range }) => ({ code, severity, message, range })), [
      { code: 'invalid-input-value', severity: 'error', message: "'env' must be one of: staging, production. Did you mean 'production'?", range: { line: 3, startCol: 11, endCol: 20 } },
      { code: 'invalid-input-value', severity: 'error', message: "'debug' must be true or false. Did you mean 'true'?", range: { line: 4, startCol: 13, endCol: 18 } },
    ]);

    const lines = splitDocumentLines(text);
    const items = findings.map(({ range, metadata }) => ({ range, metadata: metadata as DiagnosticMetadata }));
    for (const edit of planFixes(lines, items, { includeVersionUpdates: false })) {
      lines[edit.line] = lines[edit.line].slice(0, edit.startCol) + edit.newText + lines[edit.line].slice(edit.endCol);
    }
    assert.deepEqual(lines.slice(3, 5), ['      env: production # soon', '      debug: true']);
    assert.deepEqual(await validate(lines.join('\n')), []);
  });

  test('a value it cannot place exactly is marked on the input name, with no fix', async () => {
    const [finding] = await validate(documentWith(COMPONENT, 'tags: [windows]'));

    assert.deepEqual(finding.range, { line: 3, startCol: 6, endCol: 10 });
    assert.ok(finding.metadata && !('suggestion' in finding.metadata));
  });

  test('never offers to edit a value it cannot be sure of', async () => {
    const TAGS = input({ name: 'jobs', type: 'array' });
    const text = ['include:', `  - ${COMPONENT}`, '    inputs:', '      jobs:', '        - name: a', '          env: keep', '      env: stagin', '        g', ''].join('\n');
    const [finding] = await validateIncludes({
      text,
      file: '/repo/.gitlab-ci.yml',
      resolveReference: resolverFor({ kind: 'no-context' }),
      components: { findCached: async () => ({ name: 'deploy', parameters: [TAGS, ENVIRONMENTS] }), fetch: async () => null },
      resolveLocalInclude: async () => ({ kind: 'skipped' }),
    });

    assert.deepEqual(finding.range, { line: 6, startCol: 6, endCol: 9 });
    assert.ok(finding.metadata && !('suggestion' in finding.metadata));
  });

  test('says why a variable is refused', async () => {
    const [finding] = await validate(documentWith(COMPONENT, 'env: $TARGET'));

    assert.equal(finding.message, "'env' must be one of: staging, production. GitLab checks this before it fills in variables.");
  });

  test('checks local includes the same way', async () => {
    const [finding] = await validate(documentWith('local: /templates/deploy.yml', 'env: banana'));

    assert.equal(finding.code, 'invalid-input-value');
    assert.ok(finding.metadata && 'isLocalInclude' in finding.metadata);
  });

  test('an agent gets the reason, the options and the edit, and never the value', async () => {
    const text = documentWith(COMPONENT, 'env: prodction');
    const output = toOutputFinding((await validate(text))[0], text);

    assert.equal(output.reason, 'options');
    assert.deepEqual(output.options, ['staging', 'production']);
    assert.deepEqual((output.suggestedEdits as Array<{ newText: string }>).map(({ newText }) => newText), ['production']);
    assert.ok(!JSON.stringify(output).includes('prodction'));
  });
});

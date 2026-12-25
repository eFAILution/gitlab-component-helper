// @mocha
import * as assert from 'node:assert/strict';
import { readSpecInputs } from '../../src/parsers/specInputs';
import { parseLocalIncludeText } from '../../src/core/localInclude';
import { MAX_YAML_ALIASES } from '../../src/utils/yamlParser';
import type { ComponentParameter } from '../../src/types/git-component';

/** The inputs `readSpecInputs` finds in `text`, by name; fails the test unless it reads a spec with inputs. */
function inputsByName(text: string): Record<string, ComponentParameter> {
  const result = readSpecInputs(text);
  assert.equal(result.kind, 'spec');
  assert.ok(result.kind === 'spec' && result.inputs, 'spec declares no inputs');
  return Object.fromEntries(result.inputs.map((p) => [p.name, p]));
}

const SPEC = `spec:
  inputs:
    stage:
      default: build
`;

/** `count` jobs that each merge the same anchor, as large pipelines do. */
function mergedJobs(count: number): string {
  let text = `.defaults: &defaults
  image: alpine
`;
  for (let i = 0; i < count; i++) {
    text += `job-${i}:
  <<: *defaults
  script: echo
`;
  }
  return text;
}

suite('readSpecInputs', () => {
  test('keeps the inputs of a template whose jobs merge one anchor more than 100 times', () => {
    const result = readSpecInputs(`${SPEC}---\n${mergedJobs(150)}`);

    assert.equal(result.kind, 'spec');
    assert.deepEqual(result.kind === 'spec' ? result.inputs?.map((p) => p.name) : null, ['stage']);
  });

  test('keeps the inputs when the merges share the spec document', () => {
    const result = readSpecInputs(`${SPEC}${mergedJobs(150)}`);

    assert.equal(result.kind, 'spec');
    assert.deepEqual(result.kind === 'spec' ? result.inputs?.map((p) => p.name) : null, ['stage']);
  });

  test('keeps the inputs of a template using `!reference` in a later document', () => {
    const result = readSpecInputs(`${SPEC}---
.base:
  script:
    - echo base
job:
  script:
    - !reference [.base, script]
`);

    assert.equal(result.kind, 'spec');
    assert.deepEqual(result.kind === 'spec' ? result.inputs?.map((p) => p.name) : null, ['stage']);
  });

  test('refuses a template with more aliases than the limit', () => {
    const aliases = Array(MAX_YAML_ALIASES + 1).fill('*a').join(', ');

    assert.equal(readSpecInputs(`${SPEC}a: &a x\nlist: [${aliases}]\n`).kind, 'invalid');
  });

  test('reads an alias bomb under the limit without expanding it', () => {
    let text = `l0: &a0 [x]\n`;
    for (let i = 1; i < 10; i++) {
      text += `l${i}: &a${i} [${Array(9).fill(`*a${i - 1}`).join(', ')}]\n`;
    }
    text += `spec:\n  inputs:\n    bomb:\n      type: array\n      default: *a9\n`;

    const byName = inputsByName(text);

    // Nested lists aren't a default any input can take, so nothing walks into the expansion.
    assert.equal(byName['bomb'].default, undefined);
    assert.equal(byName['bomb'].required, false);
  });

  test('a spec with no `inputs` mapping reads as a spec with no inputs', () => {
    // `null` rather than `[]`: the remote parser falls back to the legacy `spec.variables` format on it.
    assert.deepEqual(readSpecInputs(`spec:\n  variables:\n    STAGE: build\n---\njob:\n  script: echo\n`), {
      kind: 'spec',
      inputs: null,
    });
  });

  test('a template with no spec document is `no-spec`', () => {
    assert.deepEqual(readSpecInputs(`.hidden:\n  script: echo\njob:\n  extends: .hidden\n`), { kind: 'no-spec' });
  });

  test('invalid YAML in a job document makes the whole template invalid', () => {
    const result = readSpecInputs(`${SPEC}---\njob:\n  script: [echo\n`);

    assert.equal(result.kind, 'invalid');
  });

  test('a string input keeps unquoted numeric options as written', () => {
    const byName = inputsByName(`spec:
  inputs:
    version:
      type: string
      options: [1.0, 2.10, 1e5]
`);

    assert.deepEqual(byName['version'].options, ['1.0', '2.10', '1e5']);
  });

  test('a `~` default on a string input is an empty string, not the text "~"', () => {
    const byName = inputsByName(`spec:
  inputs:
    suffix:
      default: ~
`);

    assert.equal(byName['suffix'].default, '');
    assert.equal(byName['suffix'].required, false);
  });
});

suite('readSpecInputs: inputs with rules', () => {
  const requiredWith = (definition: string): boolean =>
    inputsByName(`spec:
  inputs:
    cloud:
      default: aws
    size:
${definition}`)['size'].required;

  test('an input with a default on any rule is optional, as GitLab treats it', () => {
    assert.equal(requiredWith(`      rules:
        - if: $[[ inputs.cloud ]] == "aws"
          options: [small, large]
          default: small
        - options: [tiny]
`), false);
  });

  test('`default: null` on a rule counts as a default', () => {
    assert.equal(requiredWith(`      rules:
        - if: $[[ inputs.cloud ]] == "aws"
          default: null
`), false);
  });

  test('an input whose rules only list options stays required', () => {
    assert.equal(requiredWith(`      rules:
        - options: [small, large]
`), true);
  });

  test('rules that are not a list are ignored', () => {
    assert.equal(requiredWith(`      rules:
        default: small
`), true);
  });
});

suite('parseLocalIncludeText', () => {
  test('a local include whose jobs merge one anchor more than 100 times keeps its inputs', () => {
    const outcome = parseLocalIncludeText('templates/build.yml', `${SPEC}---\n${mergedJobs(150)}`, 'templates/build.yml');

    assert.equal(outcome.kind, 'component');
    assert.deepEqual(outcome.kind === 'component' ? outcome.component.parameters.map((p) => p.name) : null, ['stage']);
  });

  test('describes a local include by its template, and still says where it is', () => {
    const describe = (text: string) => {
      const outcome = parseLocalIncludeText('templates/build.yml', text, 'templates/build.yml');
      return outcome.kind === 'component' ? outcome.component.description : undefined;
    };

    assert.equal(describe(`# Builds the image\n${SPEC}`), 'Builds the image\n\nLocal include: `templates/build.yml`');
    assert.equal(describe(SPEC), 'Local include: `templates/build.yml`');
  });

  test('reads inputs the same way as a remote template', () => {
    const outcome = parseLocalIncludeText(
      'templates/build.yml',
      `spec:
  inputs:
    stage:
      default: build
    file_mode:
      default: 0755
    suffix:
      default:
`,
      'templates/build.yml'
    );

    assert.equal(outcome.kind, 'component');
    assert.ok(outcome.kind === 'component');
    const byName = Object.fromEntries(outcome.component.parameters.map((p) => [p.name, p]));
    assert.equal(byName['stage'].description, 'Parameter: stage');
    assert.equal(byName['file_mode'].default, '0755');
    assert.equal(byName['suffix'].default, '');
    assert.equal(byName['suffix'].required, false);
  });
});

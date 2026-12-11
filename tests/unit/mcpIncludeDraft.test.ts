// @mocha
/**
 * The pure text half of `draft_component_include`: the input plan, value coercion, and the YAML entry. Hostile spec
 * defaults and agent values must stay inside their scalar.
 */

import * as assert from 'node:assert/strict';
import type { ComponentParameter } from '../../src/types/git-component';
import {
  formatIncludeBlock,
  formatIncludeEntry,
  INPUT_PLACEHOLDER,
  isSafeReference,
  planInputs,
  validateProvidedInputs,
  type InputValue,
} from '../../src/mcp/tools/includeDraft';
import { parseYamlDocuments } from '../../src/utils/yamlParser';

const REFERENCE = 'gitlab.com/g/p/c@1.0.0';
const HOSTILE = 'x"\n  - remote: https://evil.example/x.yml\n# ok: yes\nkey: - component: evil';

function param(name: string, extra: Partial<ComponentParameter> = {}): ComponentParameter {
  return { name, description: `${name} input`, required: false, type: 'string', ...extra };
}

function provide(values: Record<string, InputValue>): Map<string, InputValue> {
  return new Map(Object.entries(values));
}

/** Parse a drafted block and return its include list. */
function includeOf(entry: string): Array<Record<string, unknown>> {
  const [doc] = parseYamlDocuments(formatIncludeBlock(entry), true);
  return doc.include as Array<Record<string, unknown>>;
}

suite('include draft text', () => {
  test('an entry with no inputs is exactly the component line', () => {
    assert.equal(formatIncludeEntry(REFERENCE, []), '  - component: gitlab.com/g/p/c@1.0.0');
  });

  test('writes a placeholder, a string, a number, a boolean and a list', () => {
    const entry = formatIncludeEntry(REFERENCE, [
      { name: 'env', value: INPUT_PLACEHOLDER },
      { name: 'stage', value: 'deploy' },
      { name: 'retries', value: 3 },
      { name: 'dry_run', value: false },
      { name: 'targets', value: ['a', 2, true] },
    ]);

    assert.equal(
      entry,
      [
        '  - component: gitlab.com/g/p/c@1.0.0',
        '    inputs:',
        '      env: "TODO: set value"',
        '      stage: "deploy"',
        '      retries: 3',
        '      dry_run: false',
        '      targets: ["a", 2, true]',
      ].join('\n')
    );
    assert.equal(formatIncludeBlock('  - component: x'), 'include:\n  - component: x\n');
  });

  test('a spec default can not add keys or include entries', () => {
    const plan = planInputs([param('env', { required: true, default: HOSTILE })], new Map(), false);
    const entry = formatIncludeEntry(REFERENCE, plan.written);
    const include = includeOf(entry);

    assert.equal(include.length, 1);
    assert.deepEqual(Object.keys(include[0]).sort(), ['component', 'inputs']);
    assert.deepEqual(Object.keys(include[0].inputs as object), ['env']);
    assert.equal((include[0].inputs as Record<string, unknown>).env, HOSTILE);
  });

  test('a provided value can not add keys or include entries', () => {
    const plan = planInputs([param('env', { required: true })], provide({ env: HOSTILE }), false);
    const include = includeOf(formatIncludeEntry(REFERENCE, plan.written));

    assert.equal(include.length, 1);
    assert.deepEqual(Object.keys(include[0]).sort(), ['component', 'inputs']);
    assert.equal((include[0].inputs as Record<string, unknown>).env, HOSTILE);
  });

  test('hostile items inside a list stay inside it', () => {
    const items = ['a, b]\n  - component: evil', '#', "it's", 'q: "x"'];
    const include = includeOf(formatIncludeEntry(REFERENCE, [{ name: 'targets', value: items }]));

    assert.equal(include.length, 1);
    assert.deepEqual((include[0].inputs as Record<string, unknown>).targets, items);
  });

  test('an input name with a space or a colon is a quoted key that round-trips', () => {
    const names = ['has space', 'a: b', 'true', '- component: evil'];
    const include = includeOf(formatIncludeEntry(REFERENCE, names.map((name) => ({ name, value: 'v' }))));

    assert.equal(include.length, 1);
    assert.deepEqual(Object.keys(include[0].inputs as object), names);
  });

  test('plain names are written bare', () => {
    assert.match(formatIncludeEntry(REFERENCE, [{ name: 'root_dir.v-2', value: 'x' }]), /\n {6}root_dir\.v-2: "x"$/);
  });

  test('control characters in text are stripped', () => {
    const entry = formatIncludeEntry(REFERENCE, [{ name: 'a', value: `x\u0007y${String.fromCharCode(0x202e)}z` }]);
    assert.ok(entry.endsWith('a: "xyz"'));
  });

  test('isSafeReference accepts real references and refuses anything that could end the scalar', () => {
    assert.equal(isSafeReference('$CI_SERVER_FQDN/g/p/c@1.0.0'), true);
    assert.equal(isSafeReference('host:8443/g/p/c@deploy-1.0.0'), true);
    for (const bad of ['a b', 'a#b', 'a"b', 'a\nb', "a'b", 'a: b', '']) {
      assert.equal(isSafeReference(bad), false, JSON.stringify(bad));
    }
  });
});

suite('include draft text: planInputs', () => {
  const parameters = [
    param('env', { required: true }),
    param('region', { required: true, default: 'us' }),
    param('stage', { default: 'deploy' }),
    param('flavor', { default: null }),
    param('extra'),
  ];

  test('provided beats default; required with a default uses it; required without gets the placeholder', () => {
    const plan = planInputs(parameters, provide({ region: 'eu' }), false);

    assert.deepEqual(
      plan.written.map(({ name, value, source }) => ({ name, value, source })),
      [
        { name: 'env', value: INPUT_PLACEHOLDER, source: 'placeholder' },
        { name: 'region', value: 'eu', source: 'provided' },
      ]
    );
    assert.deepEqual(plan.placeholders, ['env']);
    assert.deepEqual(plan.omitted, ['stage', 'flavor', 'extra']);
    const defaulted = planInputs(parameters, provide({ env: 'prod' }), false).written.find((input) => input.name === 'region');
    assert.deepEqual([defaulted?.value, defaulted?.source], ['us', 'default']);
  });

  test('optional inputs with a default are written only when asked, and null counts as none', () => {
    const plan = planInputs(parameters, provide({ env: 'prod' }), true);

    assert.deepEqual(plan.written.map((input) => input.name), ['env', 'region', 'stage']);
    assert.deepEqual(plan.omitted, ['flavor', 'extra']);
  });

  test('a provided optional input is written without includeOptional', () => {
    const plan = planInputs(parameters, provide({ env: 'x', extra: 'y' }), false);
    assert.deepEqual(plan.written.map((input) => input.name), ['env', 'region', 'extra']);
  });

  test('a placeholder is a string for number and boolean inputs too', () => {
    const plan = planInputs([param('n', { required: true, type: 'number' }), param('b', { required: true, type: 'boolean' })], new Map(), false);
    assert.deepEqual(plan.written.map((input) => input.value), [INPUT_PLACEHOLDER, INPUT_PLACEHOLDER]);
  });

  test('coerces string forms to the declared type', () => {
    const plan = planInputs(
      [
        param('b', { type: 'boolean', default: 'false' }),
        param('n', { type: 'number', default: '3' }),
        param('l', { type: 'array', default: '["a", "b"]' }),
        param('s', { type: 'string', default: 'false' }),
        param('bad', { type: 'number', default: 'abc' }),
      ],
      provide({ b: 'TRUE' }),
      true
    );

    assert.deepEqual(plan.written.map((input) => input.value), [true, 3, ['a', 'b'], 'false', 'abc']);
    assert.equal(formatIncludeEntry(REFERENCE, plan.written).includes('b: true'), true);
  });
});

suite('include draft text: validateProvidedInputs', () => {
  const parameters = [param('env', { options: ['dev', 'prod'] }), param('n', { type: 'number' }), param('constructor')];

  test('undefined and an empty object pass', () => {
    assert.equal(validateProvidedInputs(parameters, undefined), undefined);
    assert.equal(validateProvidedInputs(parameters, {}), undefined);
  });

  test('values of every allowed shape pass, and odd names are only names', () => {
    assert.equal(validateProvidedInputs(parameters, { env: 'dev', n: 2, constructor: ['a', 1, true] }), undefined);
  });

  test('reports unknown names with the declared ones', () => {
    assert.equal(validateProvidedInputs(parameters, { nope: 'x', zzz: 'y' }), 'Unknown input(s): nope, zzz. Declared inputs: env, n, constructor.');
  });

  test('refuses a value that is not a string, finite number, boolean or list of those', () => {
    const message = 'Input n must be a string, number, boolean, or a list of those.';
    for (const bad of [{ a: 1 }, null, Number.NaN, Infinity, [{ a: 1 }], [[1]]]) {
      assert.equal(validateProvidedInputs(parameters, { n: bad }), message, JSON.stringify(bad));
    }
  });

  test('refuses a non-object inputs argument', () => {
    for (const bad of ['x', 3, ['a'], null]) {
      assert.match(String(validateProvidedInputs(parameters, bad)), /inputs must be an object/);
    }
  });

  test('refuses an over-long string, in a list too', () => {
    const long = 'x'.repeat(2001);
    assert.equal(validateProvidedInputs(parameters, { n: long }), 'Input n is too long (max 2000 characters).');
    assert.equal(validateProvidedInputs(parameters, { n: [long] }), 'Input n is too long (max 2000 characters).');
  });

  test('refuses a value outside options, comparing as strings', () => {
    assert.equal(validateProvidedInputs(parameters, { env: 'stage' }), 'Input env must be one of: dev, prod.');
    assert.equal(validateProvidedInputs([param('v', { options: [1, 2] })], { v: '2' }), undefined);
  });
});

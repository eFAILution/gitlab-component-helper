// @mocha
/**
 * Tests how typed input values become YAML, and that the details panel's "Will insert" preview is the same text Insert
 * writes: both come from `buildInsertSnippet`, and the host receives the form through a JSON message.
 */

import * as assert from 'node:assert/strict';
import { displayDefault, formatInputValue, generateComponentText } from '../../src/providers/componentBrowserGenerate';
import { buildInsertSnippet, readInputSelections } from '../../src/providers/componentInputSelection';
import type { ComponentParameter } from '../../src/types/git-component';
import {
  displayValue, initialForm, newerVersion, previewSnippet, reconcileForm, selectionsOf, versionChoices,
  type DetailsComponent,
} from '../../src/webview/ui/details/model';
import {
  readDetailsViewState, restoreForm, toDetailsViewState,
} from '../../src/webview/ui/details/viewState';

const param = (over: Partial<ComponentParameter> & { name: string }): ComponentParameter => ({
  description: '', required: false, type: 'string', ...over,
});

const PARAMS: ComponentParameter[] = [
  param({ name: 'stage', required: true }),
  param({ name: 'image', default: 'node:22' }),
  param({ name: 'retries', type: 'number', default: 3 }),
  param({ name: 'debug', type: 'boolean', default: false }),
  param({ name: 'tags', type: 'array', default: ['a', 'b'] }),
];

const COMPONENT: DetailsComponent = {
  name: 'build', description: '', version: '1.2.0', sourcePath: 'group/project', gitlabInstance: 'gitlab.com',
  parameters: PARAMS, notes: [], rawYaml: '',
};

suite('displayDefault', () => {
  test('shows a default the way a user would type it', () => {
    assert.equal(displayDefault(param({ name: 'a', default: 'x y' })), 'x y');
    assert.equal(displayDefault(param({ name: 'a', type: 'number', default: 3 })), '3');
    assert.equal(displayDefault(param({ name: 'a', type: 'boolean', default: false })), 'false');
    assert.equal(displayDefault(param({ name: 'a', type: 'array', default: ['a'] })), '["a"]');
    assert.equal(displayDefault(param({ name: 'a' })), '');
  });
});

suite('formatInputValue', () => {
  test('quotes strings, escaping what would break the YAML', () => {
    assert.equal(formatInputValue('node:22', param({ name: 'a' })), '"node:22"');
    assert.equal(formatInputValue('say "hi"', param({ name: 'a' })), '"say \\"hi\\""');
  });

  test('writes numbers and booleans bare when they fit the type', () => {
    assert.equal(formatInputValue('3', param({ name: 'a', type: 'number' })), '3');
    assert.equal(formatInputValue('-1.5', param({ name: 'a', type: 'number' })), '-1.5');
    assert.equal(formatInputValue('TRUE', param({ name: 'a', type: 'boolean' })), 'true');
  });

  test('quotes text that does not fit the declared type rather than dropping it', () => {
    assert.equal(formatInputValue('abc', param({ name: 'a', type: 'number' })), '"abc"');
    assert.equal(formatInputValue('maybe', param({ name: 'a', type: 'boolean' })), '"maybe"');
  });

  test('writes an array as compact JSON, or quotes invalid JSON', () => {
    assert.equal(formatInputValue('[ "a", "b" ]', param({ name: 'a', type: 'array' })), '["a","b"]');
    assert.equal(formatInputValue('[oops', param({ name: 'a', type: 'array' })), '"[oops"');
  });

  test('an empty field falls back to the default or the placeholder', () => {
    assert.equal(formatInputValue('', param({ name: 'a', default: 'x' })), '"x"');
    assert.equal(formatInputValue('  ', param({ name: 'a', required: true })), '"TODO: set value"');
    assert.equal(formatInputValue('', param({ name: 'a' })), '""');
  });

  test('infers the type from the default when the spec names none', () => {
    assert.equal(formatInputValue('5', { name: 'a', default: 1 }), '5');
  });

  test('the unchanged default writes what the old default path wrote', () => {
    for (const p of PARAMS.filter(candidate => candidate.default !== undefined)) {
      const fromDefault = generateComponentText({ ...COMPONENT, parameters: [p] }, false, [p.name]);
      const fromField = generateComponentText(
        { ...COMPONENT, parameters: [p] }, false, [p.name], null, undefined, new Map([[p.name, displayDefault(p)]]),
      );
      assert.equal(fromField.replace(/ # \w+$/, ''), fromDefault.replace(/ # \w+$/, ''), p.name);
    }
  });
});

suite('generateComponentText with input values', () => {
  test('writes the typed value for a selected input, over the default and an existing value', () => {
    const text = generateComponentText(
      COMPONENT, false, ['image'], { inputs: { image: 'old' } }, undefined, new Map([['image', 'node:24']]),
    );
    assert.match(text, /image: "node:24" # optional$/);
  });

  test('ignores a value for an input that is not selected', () => {
    const text = generateComponentText(COMPONENT, false, ['stage'], null, undefined, new Map([['image', 'x']]));
    assert.doesNotMatch(text, /image/);
  });
});

suite('details inputs form', () => {
  test('opens with required inputs ticked and each field holding its default', () => {
    const form = initialForm(PARAMS);
    assert.deepEqual(form.get('stage'), { checked: true, value: '' });
    assert.deepEqual(form.get('image'), { checked: false, value: 'node:22' });
    assert.deepEqual(form.get('retries'), { checked: false, value: '3' });
  });

  test('opens an edit with the existing inputs ticked and holding their values', () => {
    const form = initialForm(PARAMS, [{ name: 'image', value: 'alpine' }, { name: 'gone', value: 'x' }]);
    assert.deepEqual(form.get('image'), { checked: true, value: 'alpine' });
    assert.equal(form.has('gone'), false);
  });

  test('keeps the user\'s edits when the version changes, and adds new inputs with their defaults', () => {
    const edited = new Map(initialForm(PARAMS)).set('image', { checked: true, value: 'mine' });
    const next = reconcileForm(edited, [PARAMS[1], param({ name: 'fresh', default: 'f' })]);
    assert.deepEqual(next.get('image'), { checked: true, value: 'mine' });
    assert.deepEqual(next.get('fresh'), { checked: false, value: 'f' });
    assert.equal(next.has('stage'), false);
  });

  test('lists the ticked inputs in the component\'s own order', () => {
    const form = new Map(initialForm(PARAMS)).set('debug', { checked: true, value: 'true' });
    assert.deepEqual(selectionsOf(PARAMS, form).map(selection => selection.name), ['stage', 'debug']);
  });

  test('copes with an input named __proto__', () => {
    const odd = [param({ name: '__proto__', required: true })];
    assert.deepEqual(selectionsOf(odd, initialForm(odd)), [{ name: '__proto__', value: '' }]);
  });
});

suite('the preview is what Insert writes', () => {
  test('through the message the panel sends and the host reads', () => {
    const form = new Map(initialForm(PARAMS))
      .set('stage', { checked: true, value: 'build' })
      .set('image', { checked: true, value: 'node:24' })
      .set('retries', { checked: true, value: '5' })
      .set('tags', { checked: true, value: '["x"]' });

    const preview = previewSnippet(COMPONENT, '1.3.0', form, 'gitlab.com');

    // What the panel posts, as VS Code carries it: JSON.
    const message = JSON.parse(JSON.stringify({ command: 'insertComponent', version: '1.3.0', inputs: selectionsOf(PARAMS, form) }));
    const inserted = buildInsertSnippet(
      { ...COMPONENT, version: message.version }, readInputSelections(message.inputs), 'gitlab.com',
    );

    assert.equal(inserted, preview);
    assert.equal(preview, [
      '  - component: $CI_SERVER_FQDN/group/project/build@1.3.0',
      '    inputs:',
      '      stage: "build" # required',
      '      image: "node:24" # optional',
      '      retries: 5 # optional',
      '      tags: ["x"] # optional',
    ].join('\n'));
  });

  test('writes no inputs block when none is ticked', () => {
    const none = new Map([...initialForm(PARAMS)].map(([name, field]) => [name, { ...field, checked: false }]));
    assert.equal(previewSnippet(COMPONENT, '1.2.0', none), '  - component: gitlab.com/group/project/build@1.2.0');
  });

  test('keeps a variable reference as written, as an in-place edit does', () => {
    const component = { ...COMPONENT, originalUrl: '${CI_SERVER_FQDN}/group/project/build@1.0.0' };
    assert.equal(
      previewSnippet(component, '2.0.0', initialForm([])),
      '  - component: ${CI_SERVER_FQDN}/group/project/build@2.0.0',
    );
  });
});

suite('readInputSelections', () => {
  test('keeps well-formed entries and drops the rest', () => {
    assert.deepEqual(
      readInputSelections([{ name: 'a', value: '1' }, { name: 5, value: 'x' }, null, { name: 'b' }, 'str']),
      [{ name: 'a', value: '1' }],
    );
    assert.deepEqual(readInputSelections('nope'), []);
  });

  test('keeps only the first entry for a repeated name', () => {
    assert.deepEqual(readInputSelections([{ name: 'a', value: '1' }, { name: 'a', value: '2' }]), [{ name: 'a', value: '1' }]);
  });
});

suite('newerVersion', () => {
  const choices = (...tags: string[]) => versionChoices(tags, COMPONENT);

  test('offers the highest stable release above the selection', () => {
    assert.equal(newerVersion(choices('1.2.0', '2.3.0', '2.0.0', 'main'), '1.2.0')?.tag, '2.3.0');
  });

  test('offers nothing when the selection is current or not a release', () => {
    assert.equal(newerVersion(choices('1.2.0', '1.1.0'), '1.2.0'), null);
    assert.equal(newerVersion(choices('1.2.0', '2.0.0'), 'main'), null);
  });

  test('compares monorepo tags by their stripped version', () => {
    const monorepo = versionChoices(['build-1.0.0', 'build-1.4.0'], { ...COMPONENT, tagPattern: '{name}-{version}' });
    assert.deepEqual(newerVersion(monorepo, 'build-1.0.0'), { tag: 'build-1.4.0', label: '1.4.0' });
  });
});

suite('displayValue', () => {
  test('shows parsed YAML values the way they would be typed', () => {
    assert.equal(displayValue('x'), 'x');
    assert.equal(displayValue(3), '3');
    assert.equal(displayValue(true), 'true');
    assert.equal(displayValue(['a']), '["a"]');
    assert.equal(displayValue(null), '');
  });
});

suite('details view state', () => {
  test('round-trips the selection and the form through setState', () => {
    const form = new Map(initialForm(PARAMS)).set('image', { checked: true, value: 'mine' });
    const saved = JSON.parse(JSON.stringify(toDetailsViewState('1.3.0', form)));
    const restored = restoreForm(initialForm(PARAMS), readDetailsViewState(saved));
    assert.deepEqual(restored.get('image'), { checked: true, value: 'mine' });
    assert.equal(readDetailsViewState(saved).selected, '1.3.0');
  });

  test('restores only inputs the form still has, and tolerates junk', () => {
    const state = readDetailsViewState({ selected: 4, fields: [['gone', true, 'x'], ['image', 1, 'x'], ['image', true, 'y']] });
    assert.equal(state.selected, null);
    assert.equal(restoreForm(initialForm(PARAMS), state).has('gone'), false);
    assert.deepEqual(restoreForm(initialForm(PARAMS), state).get('image'), { checked: true, value: 'y' });
  });
});

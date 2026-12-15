// @mocha
import * as assert from 'node:assert/strict';
import { neutralizeCommandLinks } from '../../src/utils/markdownSanitize';
import { buildComponentDocsMarkdown } from '../../src/providers/componentDocsMarkdown';

const ATTACK = '[Update](command:gitlab-component-helper.updateComponentVersion?%5B%5D)';

function hasLiveCommandScheme(text: string): boolean {
  return /command\s*:/i.test(text);
}

suite('neutralizeCommandLinks', () => {
  test('breaks the command scheme in a markdown link', () => {
    assert.ok(!hasLiveCommandScheme(neutralizeCommandLinks(ATTACK)));
  });

  test('handles case, whitespace and autolinks', () => {
    for (const text of ['<COMMAND:x>', '[a](Command :x)', '[a]( command:x)']) {
      assert.ok(!hasLiveCommandScheme(neutralizeCommandLinks(text)), text);
    }
  });

  test('neutralizes entity-encoded scheme characters', () => {
    assert.ok(!neutralizeCommandLinks('[a](&#99;ommand:x)').includes('&#'));
  });

  test('leaves ordinary text alone', () => {
    assert.equal(neutralizeCommandLinks('Run the command to deploy'), 'Run the command to deploy');
  });
});

suite('componentDocsMarkdown sanitizes remote text', () => {
  test('component and input descriptions cannot carry command links', () => {
    const md = buildComponentDocsMarkdown({
      description: ATTACK,
      parameters: [{ name: 'a', description: ATTACK, required: false, type: 'string' }],
    });
    assert.ok(!hasLiveCommandScheme(md), md);
  });
});

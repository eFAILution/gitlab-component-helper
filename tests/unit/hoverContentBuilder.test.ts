// @mocha
/**
 * Tests src/providers/hoverContentBuilder.ts, the pure markdown body the hover card emits when the cursor sits
 * on a `- component:` include.
 */

import * as assert from 'node:assert/strict';
import type { Component } from '../../src/providers/componentDetector';
import {
  buildCommandUri,
  buildComponentHoverParts,
  DETACH_HOVER_COMMAND,
  HOVER_TRUSTED_COMMANDS,
  UPDATE_COMPONENT_VERSION_COMMAND,
} from '../../src/providers/hoverContentBuilder';

const HOVER_CONTEXT = {
  documentUri: 'file:///workspace/.gitlab-ci.yml',
  position: { line: 4, character: 12 },
};

function baseComponent(overrides: Partial<Component> = {}): Component {
  return {
    name: 'deploy',
    description: 'Deploys a service to the target environment',
    parameters: [],
    ...overrides,
  };
}

/** Both parts joined, for assertions that do not care which MarkdownString a line lands in. */
function buildComponentHoverMarkdown(...args: Parameters<typeof buildComponentHoverParts>): string {
  const { details, actions } = buildComponentHoverParts(...args);
  return `${details}\n\n${actions}`;
}

function commandArgs(md: string, command: string): unknown {
  const match = md.match(new RegExp(`\\(command:${command}\\?([^)]+)\\)`));
  assert.ok(match, `no ${command} link in: ${md}`);
  return JSON.parse(decodeURIComponent(match[1]));
}

suite('buildComponentHoverMarkdown, signature line', () => {
  test('shows a package icon, the bold name and the pinned version', () => {
    const md = buildComponentHoverMarkdown(baseComponent({ version: '2.1.0' }), HOVER_CONTEXT);
    assert.ok(md.startsWith('$(package) **deploy** `2.1.0`'), md);
  });

  test('omits the version when none is pinned', () => {
    const md = buildComponentHoverMarkdown(baseComponent(), HOVER_CONTEXT);
    assert.ok(md.startsWith('$(package) **deploy**\n\n'), md);
  });

  test('adds an update hint on the signature line when a newer stable version is known', () => {
    const md = buildComponentHoverMarkdown(baseComponent({ version: '2.1.0' }), HOVER_CONTEXT, '2.3.0');
    assert.ok(md.split('\n')[0].includes('$(arrow-up) 2.3.0 available'), md);
  });

  test('no update hint when the pin is current, ahead, floating or the latest is unknown', () => {
    for (const [version, latest] of [['2.3.0', '2.3.0'], ['2.4.0', '2.3.0'], ['main', '2.3.0'], ['2.1.0', undefined]] as const) {
      const md = buildComponentHoverMarkdown(baseComponent({ version }), HOVER_CONTEXT, latest);
      assert.ok(!md.includes('available'), `${version}/${latest}: ${md}`);
      assert.ok(!md.includes('Update to'), `${version}/${latest}: ${md}`);
    }
  });

  test('uses no emoji or long dash', () => {
    const md = buildComponentHoverMarkdown(
      baseComponent({ version: '2.1.0', context: { gitlabInstance: 'gitlab.com', path: 'g/p' } }),
      HOVER_CONTEXT,
      '2.3.0',
    );
    assert.doesNotMatch(md, /\p{Extended_Pictographic}/u);
    assert.ok(!md.includes('\u2014'), md);
  });
});

suite('buildComponentHoverMarkdown, body', () => {
  test('emits the description then one list line per input, with no table', () => {
    const md = buildComponentHoverMarkdown(
      baseComponent({
        parameters: [
          { name: 'environment', description: 'Target environment', required: true, type: 'string' },
          { name: 'replicas', description: 'Number of replicas', required: false, type: 'number', default: 3 },
        ],
      }),
      HOVER_CONTEXT,
    );
    assert.ok(md.includes('Deploys a service to the target environment\n\n- **environment** *string, required* · Target environment\n- **replicas** *number* = `3` · Number of replicas'), md);
    assert.ok(!md.includes('|'), md);
  });

  test('skips the description paragraph when empty', () => {
    const md = buildComponentHoverMarkdown(baseComponent({ description: '' }), HOVER_CONTEXT);
    assert.ok(!md.includes('\n\n\n'), md);
  });
});

suite('buildComponentHoverMarkdown, action row', () => {
  test('Details link carries only the document URI and the line', () => {
    const md = buildComponentHoverMarkdown(baseComponent(), HOVER_CONTEXT);
    assert.ok(md.includes('[$(open-preview) Details]'), md);
    assert.deepStrictEqual(commandArgs(md, DETACH_HOVER_COMMAND), [HOVER_CONTEXT.documentUri, 4]);
  });

  test('Update link passes document, line and the new version', () => {
    const md = buildComponentHoverMarkdown(baseComponent({ version: '2.1.0' }), HOVER_CONTEXT, '2.3.0');
    assert.ok(md.includes('[$(arrow-up) Update to 2.3.0]'), md);
    assert.deepStrictEqual(commandArgs(md, UPDATE_COMPONENT_VERSION_COMMAND), [HOVER_CONTEXT.documentUri, 4, '2.3.0']);
  });

  test('Open in GitLab links the template file when the template path is known', () => {
    const md = buildComponentHoverMarkdown(
      baseComponent({
        context: { gitlabInstance: 'gitlab.com', path: 'group/project' },
        version: 'v1.2.3',
        templatePath: 'templates/deploy.yml',
      }),
      HOVER_CONTEXT,
    );
    assert.ok(
      md.includes('[$(link-external) Open in GitLab](https://gitlab.com/group/project/-/blob/v1.2.3/templates/deploy.yml)'),
      md,
    );
  });

  test('Open in GitLab falls back to the project URL, and is omitted without a context', () => {
    const withContext = buildComponentHoverMarkdown(
      baseComponent({ context: { gitlabInstance: 'gitlab.example.com', path: 'team/repo' } }),
      HOVER_CONTEXT,
    );
    assert.ok(withContext.includes('(https://gitlab.example.com/team/repo)'), withContext);
    assert.ok(!buildComponentHoverMarkdown(baseComponent(), HOVER_CONTEXT).includes('Open in GitLab'));
  });
});

suite('buildCommandUri', () => {
  test('escapes parentheses so the markdown link cannot end early', () => {
    const uri = buildCommandUri('x.y', ['a (b) c!*\'']);
    assert.ok(!/[()!*']/.test(uri.slice('command:x.y?'.length)), uri);
    assert.deepStrictEqual(JSON.parse(decodeURIComponent(uri.split('?')[1])), ['a (b) c!*\'']);
  });
});

suite('hover markdown trust', () => {
  test('only our own commands are enabled, so links in remote descriptions cannot run other commands', () => {
    assert.deepStrictEqual(HOVER_TRUSTED_COMMANDS, {
      enabledCommands: [DETACH_HOVER_COMMAND, UPDATE_COMPONENT_VERSION_COMMAND],
    });
  });

  test('remote description text lands only in the untrusted part, never next to our command links', () => {
    const parts = buildComponentHoverParts(
      baseComponent({ description: '[click me](command:workbench.action.terminal.new)' }),
      HOVER_CONTEXT,
      undefined,
    );
    assert.ok(!/command\s*:/i.test(parts.details), parts.details);
    assert.ok(!parts.actions.includes('click me'), parts.actions);
    assert.ok(parts.actions.includes(`command:${DETACH_HOVER_COMMAND}`));
  });

  test('a crafted project path cannot close the GitLab link and inject a command link into the trusted part', () => {
    const path = `team/repo) [x](command:${UPDATE_COMPONENT_VERSION_COMMAND}?["file:///other.yml",1,"9.9.9"]`;
    const parts = buildComponentHoverParts(
      baseComponent({ context: { gitlabInstance: 'gitlab.example.com', path } }),
      HOVER_CONTEXT,
      undefined,
    );
    const commandLinks = parts.actions.match(/\]\(command:/g) ?? [];
    assert.strictEqual(commandLinks.length, 1, parts.actions);
    assert.ok(!/[()[\]\s]/.test(parts.actions.split('Open in GitLab](')[1].slice(0, -1)), parts.actions);
  });

  test('a GitLab link that is not https is left out of the trusted part', () => {
    const parts = buildComponentHoverParts(
      baseComponent({ context: { gitlabInstance: 'javascript:alert(1)//x', path: 'a' } }),
      HOVER_CONTEXT,
      undefined,
    );
    assert.ok(!parts.actions.includes('Open in GitLab'), parts.actions);
  });

  test('the untrusted part carries no command link of ours', () => {
    const parts = buildComponentHoverParts(baseComponent({ version: '2.1.0' }), HOVER_CONTEXT, '2.3.0');
    assert.ok(!parts.details.includes('command:'), parts.details);
    assert.ok(parts.actions.includes(`command:${UPDATE_COMPONENT_VERSION_COMMAND}`));
  });
});

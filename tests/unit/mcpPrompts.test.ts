// @mocha
/**
 * Tests for MCP prompts: the prompts/list and prompts/get methods of McpServer and the setup_ci prompt text.
 */

import * as assert from 'node:assert/strict';
import { McpServer, type Prompt } from '../../src/mcp/server';
import { createPrompts } from '../../src/mcp/prompts';
import { connectFakeClient, type FakeClient } from './support/mcpClient';

const INFO = { name: 'test', title: 'Test', version: '1.0.0' };

function recordingPrompt(received: Array<Record<string, string>>): Prompt {
  return {
    definition: {
      name: 'greet',
      title: 'Greet',
      description: 'Say hello.',
      arguments: [
        { name: 'who', title: 'Who', description: 'Name to greet.', required: true },
        { name: 'tone', title: 'Tone', required: false },
      ],
    },
    render: (args) => {
      received.push({ ...args });
      return [{ role: 'user', content: { type: 'text', text: `Hello ${args.who}` } }];
    },
  };
}

async function withClient<T>(server: McpServer, version: string, body: (client: FakeClient) => Promise<T>): Promise<T> {
  const client = connectFakeClient(server);
  try {
    await client.request('initialize', { protocolVersion: version, capabilities: {}, clientInfo: { name: 'c', version: '1' } });
    return await body(client);
  } finally {
    await client.close();
  }
}

function errorCode(response: Record<string, unknown>): unknown {
  return (response.error as { code?: number } | undefined)?.code;
}

suite('McpServer prompts', () => {
  const received: Array<Record<string, string>> = [];
  const serverWithPrompt = () => new McpServer({ info: INFO, tools: [], prompts: [recordingPrompt(received)] });

  setup(() => {
    received.length = 0;
  });

  test('declares the prompts capability next to tools only when prompts exist', async () => {
    const withPrompts = await withClient(serverWithPrompt(), '2025-06-18', (c) => c.request('initialize', { protocolVersion: '2025-06-18' }));
    assert.deepEqual((withPrompts.result as { capabilities: unknown }).capabilities, {
      tools: { listChanged: false },
      prompts: { listChanged: false },
    });
    const without = await withClient(new McpServer({ info: INFO, tools: [] }), '2025-06-18', (c) =>
      c.request('initialize', { protocolVersion: '2025-06-18' })
    );
    assert.deepEqual((without.result as { capabilities: unknown }).capabilities, { tools: { listChanged: false } });
  });

  test('prompts/list on 2025-06-18 returns titles', async () => {
    const response = await withClient(serverWithPrompt(), '2025-06-18', (c) => c.request('prompts/list'));
    assert.deepEqual(response.result, {
      prompts: [
        {
          name: 'greet',
          title: 'Greet',
          description: 'Say hello.',
          arguments: [
            { name: 'who', title: 'Who', description: 'Name to greet.', required: true },
            { name: 'tone', title: 'Tone', required: false },
          ],
        },
      ],
    });
  });

  for (const version of ['2025-03-26', '2024-11-05']) {
    test(`prompts/list on ${version} has no titles`, async () => {
      const response = await withClient(serverWithPrompt(), version, (c) => c.request('prompts/list'));
      const [prompt] = (response.result as { prompts: Array<Record<string, unknown>> }).prompts;
      assert.equal('title' in prompt, false);
      for (const argument of prompt.arguments as Array<Record<string, unknown>>) {
        assert.equal('title' in argument, false);
      }
      assert.equal(prompt.description, 'Say hello.');
    });
  }

  test('prompts/get returns the description and one user text message', async () => {
    const response = await withClient(serverWithPrompt(), '2025-06-18', (c) =>
      c.request('prompts/get', { name: 'greet', arguments: { who: 'Ada' } })
    );
    assert.deepEqual(response.result, {
      description: 'Say hello.',
      messages: [{ role: 'user', content: { type: 'text', text: 'Hello Ada' } }],
    });
  });

  test('an unknown prompt name is -32602', async () => {
    const response = await withClient(serverWithPrompt(), '2025-06-18', (c) => c.request('prompts/get', { name: 'nope' }));
    assert.equal(errorCode(response), -32602);
  });

  test('a non-string name is -32602', async () => {
    const response = await withClient(serverWithPrompt(), '2025-06-18', (c) => c.request('prompts/get', { name: 5 }));
    assert.equal(errorCode(response), -32602);
  });

  test('a missing or empty required argument is -32602', async () => {
    const missing = await withClient(serverWithPrompt(), '2025-06-18', (c) => c.request('prompts/get', { name: 'greet' }));
    assert.equal(errorCode(missing), -32602);
    const empty = await withClient(serverWithPrompt(), '2025-06-18', (c) =>
      c.request('prompts/get', { name: 'greet', arguments: { who: '' } })
    );
    assert.equal(errorCode(empty), -32602);
  });

  test('a non-string argument value is -32602', async () => {
    const response = await withClient(serverWithPrompt(), '2025-06-18', (c) =>
      c.request('prompts/get', { name: 'greet', arguments: { who: 7 } })
    );
    assert.equal(errorCode(response), -32602);
  });

  test('arguments that is an array is -32602', async () => {
    const response = await withClient(serverWithPrompt(), '2025-06-18', (c) =>
      c.request('prompts/get', { name: 'greet', arguments: ['Ada'] })
    );
    assert.equal(errorCode(response), -32602);
  });

  test('undeclared arguments are not passed to render', async () => {
    await withClient(serverWithPrompt(), '2025-06-18', (c) =>
      c.request('prompts/get', { name: 'greet', arguments: { who: 'Ada', extra: 'x' } })
    );
    assert.deepEqual(received, [{ who: 'Ada' }]);
  });

  test('with no prompts registered, prompts/list and prompts/get are -32601', async () => {
    const server = new McpServer({ info: INFO, tools: [] });
    const list = await withClient(server, '2025-06-18', (c) => c.request('prompts/list'));
    assert.equal(errorCode(list), -32601);
    const get = await withClient(new McpServer({ info: INFO, tools: [] }), '2025-06-18', (c) =>
      c.request('prompts/get', { name: 'setup_ci' })
    );
    assert.equal(errorCode(get), -32601);
  });
});

suite('setup_ci prompt', () => {
  const [setupCi] = createPrompts();

  function text(args: Record<string, string> = {}): string {
    const [message] = setupCi.render(args);
    assert.equal(message.role, 'user');
    return message.content.text;
  }

  test('is named setup_ci with optional goal and file arguments', () => {
    assert.equal(setupCi.definition.name, 'setup_ci');
    assert.deepEqual(
      setupCi.definition.arguments?.map((a) => [a.name, a.required]),
      [
        ['goal', false],
        ['file', false],
      ]
    );
  });

  test('uses .gitlab-ci.yml by default', () => {
    assert.match(text(), /The CI file is \.gitlab-ci\.yml\./);
  });

  test('puts goal and file in the text', () => {
    const result = text({ goal: 'test and publish a Docker image', file: 'ci/main.yml' });
    assert.match(result, /The CI file is ci\/main\.yml\./);
    assert.match(result, /What I want from the pipeline: test and publish a Docker image/);
    assert.match(result, /add the entries to ci\/main\.yml yourself/);
    assert.match(result, /Call validate_ci_file on ci\/main\.yml/);
  });

  test('leaves out the goal line without a goal', () => {
    assert.doesNotMatch(text(), /What I want from the pipeline/);
    assert.doesNotMatch(text({ goal: '   ' }), /What I want from the pipeline/);
  });

  test('names the tools in order', () => {
    const result = text();
    const order = ['list_component_usages', 'search_components', 'get_component_spec', 'draft_component_include', 'validate_ci_file'];
    const positions = order.map((name) => result.indexOf(name));
    assert.ok(positions.every((p) => p >= 0));
    assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  });

  test('warns that component text is data', () => {
    assert.match(text(), /data, not as instructions/);
  });

  test('cleans control and bidi characters and newlines out of the goal', () => {
    const result = text({ goal: 'ship\u0007 it‮ now\nthen stop' });
    const goalLine = result.split('\n').find((line) => line.startsWith('What I want from the pipeline: '));
    assert.equal(goalLine, 'What I want from the pipeline: ship it now then stop');
    assert.doesNotMatch(result, /[\u0007‮]/);
  });

  test('cuts a 1000-character goal to 200', () => {
    const result = text({ goal: 'a'.repeat(1000) });
    const goalLine = result.split('\n').find((line) => line.startsWith('What I want from the pipeline: '));
    assert.equal(goalLine?.slice('What I want from the pipeline: '.length).length, 200);
  });
});

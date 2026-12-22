// @mocha
/**
 * Tests what the host sends the Component Browser: the trimmed tree, failed-source rows, and the page state.
 */

import * as assert from 'node:assert/strict';
import { classifySourceError, failedSourcesOf } from '../../src/providers/componentBrowserErrors';
import { toBrowserSources } from '../../src/providers/componentBrowserMessages';
import { buildBrowserPayload, fatalPayload } from '../../src/providers/componentBrowserPayload';
import type { SourceGroup } from '../../src/providers/componentBrowserTypes';

const GROUP: SourceGroup = {
  source: 'Main', type: 'source', isExpanded: true, totalComponents: 1, totalVersions: 1, projectCount: 1, componentCount: 1,
  projects: [{
    name: 'p', path: 'g/p', gitlabInstance: 'gitlab.com', type: 'project', isExpanded: false,
    components: [{
      name: 'build', description: 'Builds', rawYaml: 'spec: {}', parameters: [{ name: 'x', description: '', required: true, type: 'string' }],
      source: 'Main', sourcePath: 'g/p', gitlabInstance: 'gitlab.com', documentationUrl: '', versionCount: 1,
      defaultVersion: '1.0.0', availableVersions: ['1.0.0'], tagPattern: '{name}-{version}',
      versions: [{
        version: '1.0.0', description: '', parameters: [], documentationUrl: '', source: 'Main', sourcePath: 'g/p',
        gitlabInstance: 'gitlab.com',
      }],
    }],
  }],
};

suite('toBrowserSources', () => {
  test('keeps what the tree draws and leaves details, inputs and raw YAML on the host', () => {
    const [source] = toBrowserSources([GROUP]);
    assert.deepEqual(source.projects[0].components[0], {
      name: 'build', description: 'Builds', sourcePath: 'g/p', gitlabInstance: 'gitlab.com',
      defaultVersion: '1.0.0', availableVersions: ['1.0.0'], tagPattern: '{name}-{version}',
    });
  });

  test('survives a project or source without its list', () => {
    const broken = { ...GROUP, projects: undefined } as unknown as SourceGroup;
    assert.deepEqual(toBrowserSources([broken])[0].projects, []);
  });
});

suite('classifySourceError', () => {
  test('reads a 401 or an expired token as an auth failure with a short summary', () => {
    assert.deepEqual(classifySourceError('HTTP 401: {"error":"invalid_token"}'), {
      isAuth: true, summary: 'GitLab rejected the access token.',
    });
    assert.equal(classifySourceError('Token is expired').summary, 'Access token expired.');
  });

  test('leaves other errors as they were', () => {
    assert.deepEqual(classifySourceError('ECONNRESET'), { isAuth: false, summary: 'ECONNRESET' });
  });
});

suite('buildBrowserPayload', () => {
  test('asks for configuration when nothing is configured and nothing is cached', () => {
    assert.deepEqual(buildBrowserPayload([], {}, 0), { kind: 'noSources' });
  });

  test('shows a row for a failed source that loaded nothing', () => {
    const payload = buildBrowserPayload([], { Broken: 'HTTP 403' }, 1);
    assert.equal(payload.kind, 'ready');
    assert.deepEqual(payload.kind === 'ready' && payload.failures, [
      { source: 'Broken', raw: 'HTTP 403', isAuth: true, summary: 'GitLab rejected the access token.' },
    ]);
  });

  test('marks the error of a source that still has components as partial', () => {
    const payload = buildBrowserPayload([GROUP], { Main: 'HTTP 500' }, 1);
    assert.deepEqual(payload.kind === 'ready' && payload.failures, [
      { source: 'Main', raw: 'HTTP 500', isAuth: false, summary: 'HTTP 500', partial: true },
    ]);
  });

  test('finds the components of a source whose name has a slash under its first part', () => {
    const team: SourceGroup = { ...GROUP, source: 'Team' };
    const payload = buildBrowserPayload([team], { 'Team/Shared': 'HTTP 500', 'Other/Shared': 'HTTP 500' }, 2);
    const failures = payload.kind === 'ready' ? payload.failures : [];
    assert.deepEqual(failures.map(f => [f.source, f.partial]), [['Team/Shared', true], ['Other/Shared', undefined]]);
  });

  test('shows cached components even with nothing configured', () => {
    assert.equal(buildBrowserPayload([GROUP], {}, 0).kind, 'ready');
  });
});

suite('fatalPayload', () => {
  test('carries the message, with a summary for an auth failure', () => {
    assert.deepEqual(fatalPayload(new Error('boom')), { kind: 'fatal', message: 'boom' });
    const auth = fatalPayload('HTTP 401');
    assert.equal(auth.kind === 'fatal' && auth.authSummary, 'GitLab rejected the access token.');
  });
});

suite('failedSourcesOf', () => {
  test('keeps the order of the errors', () => {
    assert.deepEqual(failedSourcesOf({ B: 'x', A: 'y' }, new Set()).map(f => f.source), ['B', 'A']);
  });
});

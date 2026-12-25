// @mocha
/**
 * Tests the catalog-fetch pipeline against the real production helpers in
 * src/services/component/componentFetcherTemplates.ts — `fetchAllTemplateFiles` (the templates/ tree-walk plus one
 * subdirectory level) and `buildCatalogComponents` (per-file fetch, spec-parse, and the skip/fallback rules).
 *
 * These are the vscode-free pieces `ComponentFetcher.fetchCatalogData` delegates to, so a duck-typed
 * `CatalogHttpClient` mock exercises the same code production runs. The leaf helpers (`deriveComponentName`,
 * `filterYamlBlobs`, `GitLabSpecParser.parse`) are covered directly elsewhere; this suite covers the wiring:
 * which files become components, which are dropped, and how the ref flows through.
 */

import * as assert from 'node:assert/strict';
import type { GitLabTreeItem } from '../../src/types/api';
import {
  buildCatalogComponents,
  fetchAllTemplateFiles,
  type CatalogHttpClient,
} from '../../src/services/component/componentFetcherTemplates';

// ---------------------------------------------------------------------------
// Fixture helpers — GitLab repository-tree entry shapes
// ---------------------------------------------------------------------------
function makeTreeItem(name: string, type: 'tree' | 'blob', pathPrefix: string): GitLabTreeItem {
  const path = `${pathPrefix}/${name}`;
  return { id: `sha-${name}`, name, type, path, mode: type === 'tree' ? '040000' : '100644' };
}

function makeTemplateItem(relativePath: string): GitLabTreeItem {
  const parts = relativePath.split('/');
  const name = parts[parts.length - 1];
  const prefix = 'templates' + (parts.length > 1 ? '/' + parts.slice(0, -1).join('/') : '');
  return makeTreeItem(name, 'blob', prefix);
}

// ---------------------------------------------------------------------------
// Minimal CatalogHttpClient mock — resolves requests against a URL map
// (exact match first, then longest matching prefix). A `null` value 404s.
// Like GitLab, a single request for a list returns only its first page of 20.
// ---------------------------------------------------------------------------
const GITLAB_DEFAULT_PER_PAGE = 20;

class MockHttpClient implements CatalogHttpClient {
  readonly requests: Array<{ type: 'json' | 'pages' | 'text'; url: string }> = [];

  constructor(private readonly urlMap: Record<string, unknown>) {}

  async fetchJson<T = unknown>(url: string): Promise<T> {
    this.requests.push({ type: 'json', url });
    const response = this.resolve(url);
    return (Array.isArray(response) ? response.slice(0, GITLAB_DEFAULT_PER_PAGE) : response) as T;
  }

  async fetchAllPages<T = unknown>(url: string): Promise<T[]> {
    this.requests.push({ type: 'pages', url });
    const response = this.resolve(url);
    return (Array.isArray(response) ? response : []) as T[];
  }

  async fetchText(url: string): Promise<string> {
    this.requests.push({ type: 'text', url });
    const response = this.resolve(url);
    return typeof response === 'string' ? response : JSON.stringify(response);
  }

  async processBatch<T, R>(items: T[], processor: (item: T) => Promise<R>): Promise<R[]> {
    const results: R[] = [];
    for (const item of items) {
      results.push(await processor(item));
    }
    return results;
  }

  private resolve(url: string): unknown {
    if (url in this.urlMap) {
      const value = this.urlMap[url];
      if (value === null) throw Object.assign(new Error(`404: ${url}`), { statusCode: 404 });
      return value;
    }
    const prefix = Object.keys(this.urlMap)
      .filter((k) => url.startsWith(k))
      .sort((a, b) => b.length - a.length)[0];
    if (prefix === undefined) throw Object.assign(new Error(`404: ${url}`), { statusCode: 404 });
    const value = this.urlMap[prefix];
    if (value === null) throw Object.assign(new Error(`404: ${url}`), { statusCode: 404 });
    return value;
  }
}

// ---------------------------------------------------------------------------
// Shared fixtures
// ---------------------------------------------------------------------------
const API = 'https://gitlab.example.com/api/v4';
const PROJECT = 'group/my-components';
const PROJECT_ID = 42;
const REF = 'main';

const TEMPLATE_DEPLOY = `# Deploy component
spec:
  inputs:
    environment:
      description: "Target environment"
      default: "staging"
      type: "string"
    dry_run:
      description: "Run without making changes"
      default: false
      type: "boolean"
---
deploy-job:
  stage: deploy
  script:
    - echo "Deploying to $[[ inputs.environment ]]"`;

const TEMPLATE_LINT = `# Lint component
spec:
  inputs:
    fail_fast:
      description: "Stop on first error"
      default: true
      type: "boolean"
---
lint-job:
  stage: test
  script:
    - echo "Linting code"`;

const TEMPLATE_SECURITY_SCAN = `# Security scanner component
spec:
  inputs:
    severity:
      description: "Minimum severity to report"
      default: "medium"
      type: "string"
---
security-scan:
  stage: test
  script:
    - echo "Scanning for vulnerabilities"`;

// No spec: section — production treats this as a non-component and drops it.
const TEMPLATE_NO_SPEC = `# Simple deployment
deploy:
  stage: deploy
  script:
    - echo "Deploying"`;

// URLs the pipeline issues, parameterised by ref.
function treeUrl(path: string, ref = REF): string {
  return `${API}/projects/${encodeURIComponent(PROJECT)}/repository/tree?path=${encodeURIComponent(path)}&ref=${ref}`;
}
function rawUrl(templatePath: string, ref = REF): string {
  return `${API}/projects/${PROJECT_ID}/repository/files/${encodeURIComponent(templatePath)}/raw?ref=${ref}`;
}

/**
 * Run the full pipeline (tree-walk → build components) the way `fetchCatalogData` does, at the default ref.
 */
async function runPipeline(http: MockHttpClient, ref = REF) {
  const yamlFiles = await fetchAllTemplateFiles(http, API, PROJECT, ref);
  return buildCatalogComponents(http, API, PROJECT_ID, yamlFiles, ref, 5);
}

// ---------------------------------------------------------------------------
suite('catalog pipeline — flat template layout', () => {
  test('templates/*.yml and *.yaml become components (single-file form)', async () => {
    const http = new MockHttpClient({
      [treeUrl('templates')]: [makeTemplateItem('deploy.yml'), makeTemplateItem('lint.yaml')],
      [rawUrl('templates/deploy.yml')]: TEMPLATE_DEPLOY,
      [rawUrl('templates/lint.yaml')]: TEMPLATE_LINT,
    });

    const components = await runPipeline(http);

    assert.deepStrictEqual(
      components.map((c) => c.name).sort(),
      ['deploy', 'lint'],
    );
    const deploy = components.find((c) => c.name === 'deploy');
    assert.ok(deploy, 'deploy component missing');
    assert.strictEqual(deploy.variables.length, 2);
    assert.deepStrictEqual(
      deploy.variables.map((v) => v.name),
      ['environment', 'dry_run'],
    );
    assert.strictEqual(deploy.description, 'Deploy component');
    assert.strictEqual(deploy.templatePath, 'templates/deploy.yml');
  });

  test('a template without a description shows its README, else the project description', async () => {
    const plain = 'spec:\n  inputs:\n    stage:\n---\njob:\n  script: echo\n';
    const describe = async (readme: Record<string, string>) => {
      const http = new MockHttpClient({ [treeUrl('templates')]: [makeTemplateItem('plain.yml')], [rawUrl('templates/plain.yml')]: plain, ...readme });
      const yamlFiles = await fetchAllTemplateFiles(http, API, PROJECT, REF);
      const [component] = await buildCatalogComponents(http, API, PROJECT_ID, yamlFiles, REF, 5, undefined, undefined, 'From the project');
      return component.description;
    };

    assert.strictEqual(await describe({ [rawUrl('README.md')]: 'From the README' }), 'From the README');
    assert.strictEqual(await describe({}), 'From the project');
  });

  test('a template that throws on parse is dropped, not the whole catalog', async () => {
    const http = new MockHttpClient({
      [treeUrl('templates')]: [makeTemplateItem('deploy.yml'), makeTemplateItem('broken.yml')],
      [rawUrl('templates/deploy.yml')]: TEMPLATE_DEPLOY,
      // Empty body — GitLabSpecParser.parse throws on this. The bad template must be
      // skipped (return null), not abort the entire catalog fetch.
      [rawUrl('templates/broken.yml')]: '',
    });

    const components = await runPipeline(http);

    assert.deepStrictEqual(
      components.map((c) => c.name),
      ['deploy'],
      'valid component should survive a sibling template that throws on parse',
    );
  });
});

suite('catalog pipeline — subdirectory layout (canonical template.yml)', () => {
  test('templates/<dir>/template.yml becomes component <dir>', async () => {
    const http = new MockHttpClient({
      [treeUrl('templates')]: [makeTreeItem('security', 'tree', 'templates')],
      [treeUrl('templates/security')]: [makeTemplateItem('security/template.yml')],
      [rawUrl('templates/security/template.yml')]: TEMPLATE_SECURITY_SCAN,
    });

    const components = await runPipeline(http);

    assert.deepStrictEqual(
      components.map((c) => c.name),
      ['security'],
    );
    const security = components[0];
    assert.strictEqual(security.variables.length, 1);
    assert.strictEqual(security.variables[0].name, 'severity');
    assert.strictEqual(security.description, 'Security scanner component');
  });

  test('non-canonical files in a subdirectory are not components', async () => {
    // scan.yml / lint.yaml under templates/security/ aren't template.yml → deriveComponentName returns null → dropped.
    const http = new MockHttpClient({
      [treeUrl('templates')]: [makeTreeItem('security', 'tree', 'templates')],
      [treeUrl('templates/security')]: [
        makeTemplateItem('security/scan.yml'),
        makeTemplateItem('security/lint.yaml'),
      ],
      [rawUrl('templates/security/scan.yml')]: TEMPLATE_SECURITY_SCAN,
      [rawUrl('templates/security/lint.yaml')]: TEMPLATE_LINT,
    });

    const components = await runPipeline(http);

    assert.deepStrictEqual(components, []);
  });
});

suite('catalog pipeline — mixed layout', () => {
  test('flat single-file + subdirectory template.yml components coexist', async () => {
    const http = new MockHttpClient({
      [treeUrl('templates')]: [
        makeTemplateItem('deploy.yml'),
        makeTreeItem('security', 'tree', 'templates'),
        makeTreeItem('test', 'tree', 'templates'),
      ],
      [treeUrl('templates/security')]: [makeTemplateItem('security/template.yml')],
      [treeUrl('templates/test')]: [makeTemplateItem('test/template.yaml')],
      [rawUrl('templates/deploy.yml')]: TEMPLATE_DEPLOY,
      [rawUrl('templates/security/template.yml')]: TEMPLATE_SECURITY_SCAN,
      [rawUrl('templates/test/template.yaml')]: TEMPLATE_LINT,
    });

    const components = await runPipeline(http);

    assert.deepStrictEqual(
      components.map((c) => c.name).sort(),
      ['deploy', 'security', 'test'],
    );
  });
});

suite('catalog pipeline — filtering', () => {
  test('non-YAML files and deeper-than-one-level directories are ignored', async () => {
    const http = new MockHttpClient({
      [treeUrl('templates')]: [
        makeTemplateItem('deploy.yml'),
        makeTreeItem('README.md', 'blob', 'templates'), // non-YAML blob at root
        makeTreeItem('docs', 'tree', 'templates'),
      ],
      [treeUrl('templates/docs')]: [
        makeTreeItem('guide.md', 'blob', 'templates/docs'), // non-YAML in subdir
        makeTemplateItem('docs/template.yml'),
        makeTreeItem('deeper', 'tree', 'templates/docs'), // deeper nesting — not traversed
      ],
      [rawUrl('templates/deploy.yml')]: TEMPLATE_DEPLOY,
      [rawUrl('templates/docs/template.yml')]: TEMPLATE_LINT,
    });

    const components = await runPipeline(http);

    // README.md and guide.md are filtered by filterYamlBlobs; the `deeper` tree is never fetched.
    assert.deepStrictEqual(
      components.map((c) => c.name).sort(),
      ['deploy', 'docs'],
    );
  });

  test('a template that starts with a divider is listed with its inputs', async () => {
    const http = new MockHttpClient({
      [treeUrl('templates')]: [makeTemplateItem('deploy.yml')],
      [rawUrl('templates/deploy.yml')]: `---\n${TEMPLATE_DEPLOY}`,
    });

    const components = await runPipeline(http);
    const [plain] = await runPipeline(new MockHttpClient({
      [treeUrl('templates')]: [makeTemplateItem('deploy.yml')],
      [rawUrl('templates/deploy.yml')]: TEMPLATE_DEPLOY,
    }));

    assert.deepStrictEqual(components, [plain]);
    assert.ok(plain.variables.length > 0);
  });

  test('empty templates directory yields no components', async () => {
    const http = new MockHttpClient({ [treeUrl('templates')]: [] });
    assert.deepStrictEqual(await runPipeline(http), []);
  });
});

suite('catalog pipeline — templates dropped by production rules', () => {
  test('a template without a spec: section is not a component', async () => {
    const http = new MockHttpClient({
      [treeUrl('templates')]: [makeTemplateItem('simple-deploy.yml')],
      [rawUrl('templates/simple-deploy.yml')]: TEMPLATE_NO_SPEC,
    });

    // isValidComponent is false → dropped, even though the path is a valid single-file layout.
    assert.deepStrictEqual(await runPipeline(http), []);
  });

  test('a template whose content cannot be fetched is dropped', async () => {
    const http = new MockHttpClient({
      [treeUrl('templates')]: [makeTemplateItem('deploy.yml')],
      // No raw-content entry → fetchText 404s → the file is dropped.
    });

    assert.deepStrictEqual(await runPipeline(http), []);
  });
});

suite('catalog pipeline — ref handling', () => {
  test('the supplied ref flows into tree/raw URLs and latest_version', async () => {
    const ref = 'release/2.0';
    const http = new MockHttpClient({
      [treeUrl('templates', ref)]: [makeTemplateItem('deploy.yml')],
      [rawUrl('templates/deploy.yml', ref)]: TEMPLATE_DEPLOY,
    });

    const components = await runPipeline(http, ref);

    assert.strictEqual(components.length, 1);
    assert.strictEqual(components[0].latest_version, ref);
  });
});

suite('catalog pipeline — paginated tree', () => {
  test('components past the first page of the templates/ listing are found', async () => {
    const names = Array.from({ length: GITLAB_DEFAULT_PER_PAGE + 2 }, (_, i) => `component-${String(i).padStart(2, '0')}`);
    const urlMap: Record<string, unknown> = {
      [treeUrl('templates')]: names.map((name) => makeTreeItem(name, 'tree', 'templates')),
    };
    for (const name of names) {
      urlMap[treeUrl(`templates/${name}`)] = [makeTemplateItem(`${name}/template.yml`)];
      urlMap[rawUrl(`templates/${name}/template.yml`)] = TEMPLATE_LINT;
    }

    const components = await runPipeline(new MockHttpClient(urlMap));

    assert.deepStrictEqual(components.map((c) => c.name).sort(), names);
  });

  test('templates past the first page of a subdirectory listing are found', async () => {
    const files = Array.from({ length: GITLAB_DEFAULT_PER_PAGE }, (_, i) => makeTreeItem(`notes-${i}.md`, 'blob', 'templates/deploy'));
    const http = new MockHttpClient({
      [treeUrl('templates')]: [makeTreeItem('deploy', 'tree', 'templates')],
      [treeUrl('templates/deploy')]: [...files, makeTemplateItem('deploy/template.yml')],
      [rawUrl('templates/deploy/template.yml')]: TEMPLATE_DEPLOY,
    });

    const components = await runPipeline(http);

    assert.deepStrictEqual(components.map((c) => c.name), ['deploy']);
  });
});

suite('catalog pipeline — multiple subdirectories', () => {
  test('each subdirectory is scanned independently for its template.yml', async () => {
    const http = new MockHttpClient({
      [treeUrl('templates')]: [
        makeTreeItem('deploy', 'tree', 'templates'),
        makeTreeItem('test', 'tree', 'templates'),
        makeTreeItem('security', 'tree', 'templates'),
      ],
      [treeUrl('templates/deploy')]: [makeTemplateItem('deploy/template.yml')],
      [treeUrl('templates/test')]: [makeTemplateItem('test/template.yaml')],
      [treeUrl('templates/security')]: [makeTemplateItem('security/template.yml')],
      [rawUrl('templates/deploy/template.yml')]: TEMPLATE_DEPLOY,
      [rawUrl('templates/test/template.yaml')]: TEMPLATE_LINT,
      [rawUrl('templates/security/template.yml')]: TEMPLATE_SECURITY_SCAN,
    });

    const components = await runPipeline(http);

    assert.deepStrictEqual(
      components.map((c) => c.name).sort(),
      ['deploy', 'security', 'test'],
    );
  });
});

// ---------------------------------------------------------------------------
// A bad folder or file must not sink the scan, but the caller has to learn that the listing may be incomplete.
// ---------------------------------------------------------------------------
suite('catalog pipeline — read errors', () => {
  /** The mock above, except that the given URLs fail with an HTTP status. */
  function withFailures(inner: MockHttpClient, failing: Record<string, number>): CatalogHttpClient {
    const fail = (url: string): void => {
      if (url in failing) throw Object.assign(new Error(`HTTP ${failing[url]}`), { statusCode: failing[url] });
    };
    return {
      fetchJson: inner.fetchJson.bind(inner),
      fetchAllPages: async <T>(url: string) => {
        fail(url);
        return inner.fetchAllPages<T>(url);
      },
      fetchText: async (url: string) => {
        fail(url);
        return inner.fetchText(url);
      },
      processBatch: inner.processBatch.bind(inner),
    };
  }

  const tree = {
    [treeUrl('templates')]: [makeTemplateItem('deploy.yml'), makeTreeItem('sub', 'tree', 'templates')],
    [treeUrl('templates/sub')]: [makeTemplateItem('sub/template.yml')],
    [rawUrl('templates/deploy.yml')]: TEMPLATE_DEPLOY,
    [rawUrl('templates/sub/template.yml')]: TEMPLATE_LINT,
  };

  async function run(failing: Record<string, number>, extra: Record<string, unknown> = {}) {
    const http = withFailures(new MockHttpClient({ ...tree, ...extra }), failing);
    const errors: unknown[] = [];
    const onReadError = (error: unknown): void => {
      errors.push(error);
    };
    const yamlFiles = await fetchAllTemplateFiles(http, API, PROJECT, REF, undefined, onReadError);
    const components = await buildCatalogComponents(http, API, PROJECT_ID, yamlFiles, REF, 5, undefined, onReadError);
    return { errors, names: components.map((c) => c.name).sort() };
  }

  test('a 429 on a tree listing is reported and the other folders still come back', async () => {
    const { errors, names } = await run({ [treeUrl('templates/sub')]: 429 });
    assert.equal(errors.length, 1);
    assert.equal((errors[0] as { statusCode: number }).statusCode, 429);
    assert.deepStrictEqual(names, ['deploy']);
  });

  test('a 429 on a raw file is reported and the other templates still come back', async () => {
    const { errors, names } = await run({ [rawUrl('templates/deploy.yml')]: 429 });
    assert.equal(errors.length, 1);
    assert.deepStrictEqual(names, ['sub']);
  });

  test('401, 408 and 500 are reported too', async () => {
    for (const status of [401, 408, 500]) {
      const { errors } = await run({ [treeUrl('templates/sub')]: status });
      assert.equal(errors.length, 1, `status ${status}`);
    }
  });

  test('403 and 404 are not reported', async () => {
    for (const status of [403, 404]) {
      const { errors, names } = await run({ [treeUrl('templates/sub')]: status, [rawUrl('templates/deploy.yml')]: status });
      assert.deepStrictEqual(errors, [], `status ${status}`);
      assert.deepStrictEqual(names, []);
    }
  });

  test('a template that fetched but does not parse is not a read error', async () => {
    const { errors, names } = await run({}, { [rawUrl('templates/deploy.yml')]: TEMPLATE_NO_SPEC });
    assert.deepStrictEqual(errors, []);
    assert.deepStrictEqual(names, ['sub']);
  });

  test('a README that fails to fetch is not a read error', async () => {
    const noDescription = 'spec:\n  inputs:\n    stage:\n      default: "x"\n---\njob:\n  script:\n    - echo\n';
    const { errors, names } = await run(
      { [rawUrl('templates/README.md')]: 500, [rawUrl('README.md')]: 500 },
      { [rawUrl('templates/deploy.yml')]: noDescription },
    );
    assert.deepStrictEqual(errors, []);
    assert.deepStrictEqual(names, ['deploy', 'sub']);
  });
});

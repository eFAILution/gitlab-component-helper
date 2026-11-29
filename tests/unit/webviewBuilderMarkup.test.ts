// @mocha
/**
 * Guards over what the webview documents actually render.
 *
 * The compiler already rejects malformed markup, and eslint rejects inline styles, handlers and raw HTML in the view
 * source. These render each document from fixtures and check the properties neither can see: that the output carries no
 * code the CSP would block, that publisher-controlled text stays inert, and that state embedded for the client script
 * round-trips.
 */

import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { renderDocument } from '../../src/webview/render';
import type { DetailsState } from '../../src/webview/ui/details/model';
import { ComponentDetailsView } from '../../src/webview/views/ComponentDetailsView';
import { LoadingView } from '../../src/webview/views/LoadingView';

const WEBVIEW_DIR = path.resolve(__dirname, '..', '..', 'src', 'webview');

/** A legal git tag and a legal component description, so a publisher can ship either. */
const HOSTILE = `x"'><img src=x onerror=alert(1)></script><script>alert(2)</script>`;

const assets = (client?: string) => ({
  cspSource: 'vscode-webview://origin',
  nonce: 'NONCE123',
  styleUri: 'vscode-webview://origin/styles/view.css',
  scriptUri: client && `vscode-webview://origin/client/${client}.js`,
});

const DETAILS_STATE: DetailsState = {
  component: {
    name: HOSTILE, description: HOSTILE, version: `${HOSTILE}-1`, sourcePath: HOSTILE, gitlabInstance: HOSTILE,
    parameters: [{ name: HOSTILE, description: HOSTILE, required: true, type: HOSTILE, default: HOSTILE }],
    summary: HOSTILE, usage: HOSTILE, notes: [HOSTILE], rawYaml: HOSTILE, tagPattern: '{name}-{version}',
  },
  availableVersions: [`${HOSTILE}-1`, `${HOSTILE}-2`],
  versionsLoaded: true,
  links: { documentationUrl: 'https://docs.example.com/?a=1&b=2', templateFileUrl: 'https://gitlab.com/t.yml' },
  serverFqdn: HOSTILE,
  initialInputs: [{ name: HOSTILE, value: HOSTILE }],
};

/** Every document, rendered with fixtures that exercise each field, and the client script it loads. */
const VIEWS: Record<string, { html: string; client: string }> = {
  browserShell: { html: renderDocument(LoadingView, assets('componentBrowser')), client: 'componentBrowser' },
  details: {
    html: renderDocument(ComponentDetailsView, { ...assets('componentDetails'), name: HOSTILE, state: DETAILS_STATE }),
    client: 'componentDetails',
  },
};

/** Inline code the document's nonce CSP blocks, so it would silently not run. */
const INLINE_CODE: Record<string, RegExp> = {
  'inline <script>': /<script(?![^>]*\bsrc=)(?![^>]*type="application\/json")[^>]*>/i,
  'inline <style>': /<style[\s>]/i,
  'inline event handler': /<[a-z][^>]*\son[a-z]+=/i,
  'inline style attribute': /<[a-z][^>]*\sstyle=/i,
};

suite('webview documents', () => {
  for (const [name, { html, client }] of Object.entries(VIEWS)) {
    suite(name, () => {
      test('carries no inline code the CSP would block', () => {
        const found = Object.entries(INLINE_CODE).filter(([, pattern]) => pattern.test(html)).map(([kind]) => kind);
        assert.deepEqual(found, []);
      });

      test('sets the CSP and nonces every script', () => {
        assert.match(html, /^<!doctype html><html lang="en"><head>/);
        assert.match(
          html,
          /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; [^"]*'nonce-NONCE123';"/,
        );
        for (const [tag] of html.matchAll(/<script[^>]*>/gi)) {
          assert.match(tag, /\snonce="NONCE123"/, tag);
        }
      });

      test('keeps publisher text inert', () => {
        assert.doesNotMatch(html, /<img/i);
        assert.doesNotMatch(html, /<script>alert/i);
      });

      test('has the #root the client script mounts into, and its script', () => {
        assert.match(html, /<div id="root"/);
        assert.match(html, new RegExp(`<script nonce="NONCE123" src="vscode-webview://origin/client/${client}.js">`));
        assert.ok(fs.existsSync(path.join(WEBVIEW_DIR, 'client', `${client}.ts`)));
      });
    });
  }

  test('the browser shell shows a loading state until the app mounts', () => {
    assert.match(VIEWS.browserShell.html, /role="status"/);
  });
});

suite('bootstrap data', () => {
  test('the details state round-trips, including a closing script tag', () => {
    const match = VIEWS.details.html.match(
      /<script type="application\/json" id="details-bootstrap" nonce="NONCE123">(.*?)<\/script>/,
    );
    assert.ok(match, 'no #details-bootstrap block');
    assert.deepEqual(JSON.parse(match[1]), DETAILS_STATE);
  });
});

suite('details link handling', () => {
  const sources = ['client/componentDetails.ts', 'ui/details/Extras.tsx', 'ui/details/App.tsx']
    .map(file => fs.readFileSync(path.join(WEBVIEW_DIR, file), 'utf8'));

  test('no script assigns a URL to a navigable property', () => {
    // Component metadata reaches the panel by message and is attacker-influenced (`documentation_url` is set by whoever
    // publishes the component). Links are opened by the extension host instead, so there must be no sink here.
    for (const source of sources) {
      assert.doesNotMatch(source, /\.(href|src|action)\s*=/);
      assert.doesNotMatch(source, /\b(location|window\.open)\b/);
    }
  });

  test('the document never puts a metadata URL in an href', () => {
    const hrefs = [...VIEWS.details.html.matchAll(/href="([^"]*)"/g)].map(match => match[1]);
    assert.deepEqual(hrefs.filter(href => !href.startsWith('vscode-webview://')), []);
  });
});

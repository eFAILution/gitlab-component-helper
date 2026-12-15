// @mocha
/**
 * Guards against publisher-controlled text being executed in the Component Browser.
 *
 * Component names, version tags and spec fields are set by whoever publishes the component, and git accepts quotes and
 * angle brackets in a tag name. The browser's CSP blocks inline handlers, so the sinks that remain are the markup the
 * client script assembles and the names it uses as object keys; `handlerArg` is guarded here while it still exists.
 */

import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { handlerArg } from '../../src/webview/inlineMarkdown';

/** What the browser does to an attribute value before the handler's JavaScript sees it. */
function decodeAttribute(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Each of these is a legal git tag name (`git check-ref-format`), so a publisher can ship any of them. */
const HOSTILE = [
  `x'-alert(1)-'`,
  `x"-alert(1)-"`,
  `<img/src/onerror=alert(1)>`,
  `x\\'-alert(1)-\\'`,
  `x");alert(1);("`,
  `&quot;);alert(1);(&quot;`,
  `</script><script>alert(1)</script>`,
];

suite('handlerArg', () => {
  test('never leaves a raw quote or bracket in the attribute text', () => {
    for (const value of HOSTILE) {
      assert.doesNotMatch(handlerArg(value), /["'<>]/, `raw metacharacter for ${JSON.stringify(value)}`);
    }
  });

  test('decodes to exactly one string literal equal to the input', () => {
    // JSON string syntax is a subset of JavaScript string-literal syntax, so if the decoded text parses as a JSON
    // string equal to the input, the handler receives that value and nothing else runs.
    for (const value of [...HOSTILE, 'my-component', 'v1.2.3', '']) {
      assert.equal(JSON.parse(decodeAttribute(handlerArg(value))), value);
    }
  });

  test('treats undefined as an empty string', () => {
    assert.equal(JSON.parse(decodeAttribute(handlerArg(undefined))), '');
  });
});

suite('Component Browser client code', () => {
  /** The client entry plus every module of the webview UI it bundles. */
  const files = ['client', 'ui']
    .flatMap(dir => listSources(path.resolve(__dirname, '..', '..', 'src', 'webview', dir)));

  test('builds markup only through the escaping renderer', () => {
    // The only raw-HTML sink is the Markdown component, which escapes before formatting; anything else would interpolate
    // a version or name into markup.
    for (const file of files) {
      const code = fs.readFileSync(file, 'utf8');
      assert.doesNotMatch(code, /\.(innerHTML|outerHTML)\s*=/, file);
      assert.doesNotMatch(code, /insertAdjacentHTML/, file);
      for (const line of code.match(/dangerouslySetInnerHTML=.*$/gm) ?? []) {
        assert.match(line, /renderInlineMarkdown\(/, `${file}: ${line}`);
      }
    }
  });

  test('never writes handler source text', () => {
    // `setAttribute('onclick', `…${version}…`)` puts the version inside JavaScript, which a quote breaks out of.
    for (const file of files) {
      assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /setAttribute\(\s*['"`]on[a-z]+/, file);
    }
  });

  test('keys publisher-controlled names only into Maps and Sets', () => {
    // `__proto__` is a legal file name and git tag. On a plain object, `data[name] = …` with it set writes through to
    // Object.prototype; a Map has no such keys, so the class of bug is gone rather than filtered.
    for (const file of files) {
      const code = fs.readFileSync(file, 'utf8').split('\n').filter(line => !/^\s*(\*|\/\/)/.test(line)).join('\n');
      assert.doesNotMatch(code, /\w+\[[^\]\n]+\]\[[^\]\n]+\]\s*=(?!=)/, `${file}: two-level bracket write`);
      assert.doesNotMatch(code, /Object\.fromEntries|Object\.assign\(\{\}/, `${file}: builds a plain object from names`);
    }
  });
});

function listSources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return listSources(full);
    }
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [full] : [];
  });
}

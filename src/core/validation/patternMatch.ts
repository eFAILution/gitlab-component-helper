/**
 * Test text against a component's `regex:`. The pattern comes from someone else's template, so it runs with a time
 * limit: a pattern that would run away is given up on instead of freezing the editor.
 */

import { createContext, Script } from 'node:vm';

const TIMEOUT_MS = 50;
const script = new Script('new RegExp(pattern, "u").test(text)');
const context = createContext(Object.create(null) as Record<string, unknown>);

/**
 * Whether `text` matches `pattern`, or can't be told not to. GitLab uses RE2, and the `u` flag makes JavaScript refuse
 * RE2-only syntax (`\A`, `(?i)`) instead of misreading it. A named class like `[[:alpha:]]` would still be misread, and
 * `.` and `\s` treat a carriage return or a non-ASCII space differently, so those count as a match too.
 */
export function matchesPattern(pattern: string, text: string): boolean {
  if (pattern.includes('[:') || /[^\S \t\n\f]/.test(text)) return true;
  context.pattern = pattern;
  context.text = text;
  try {
    return script.runInContext(context, { timeout: TIMEOUT_MS }) === true;
  } catch {
    return true;
  }
}

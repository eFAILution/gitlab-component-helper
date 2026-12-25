/**
 * Read what a component template says about itself: its `spec:description`, or else a comment at the top of the file.
 */

/** Words that make up a banner such as `# GitLab CI/CD component`, which says nothing about this template. */
const BANNER_WORDS = new Set([
  'a', 'an', 'the', 'for', 'of', 'gitlab', 'ci', 'cd', 'yml', 'yaml', 'generic', 'shared', 'common', 'reusable',
  'component', 'components', 'template', 'templates', 'pipeline', 'pipelines', 'job', 'jobs', 'helper', 'helpers',
  'config', 'configuration', 'file', 'definition', 'definitions',
]);

/** Comments written for a tool or a lawyer. */
const NOT_PROSE = /^(yaml-language-server|yamllint|shellcheck|prettier-|vim?:|-\*-|renovate|checkov|kics|SPDX-|copyright\b|\(c\)|©|!)/i;

/** The start of a license text, which runs to the end of its comment block. */
const LICENSE_TEXT = /^(licensed under|permission is hereby|all rights reserved|(the )?(MIT|ISC|BSD|Apache|GNU|Mozilla)\b[\w ,.-]*? licen[sc]e\b)/i;

/** A commented-out setting (`include:`, `- local: x`) or a bare file path. */
const NOT_A_SENTENCE = /^(-\s*)?[a-z_][\w.-]*:(\s|$)|^\S+\.ya?ml$/;

/** The README once told authors to write `# @gch: summary: …`. Its `usage` and `note` lines aren't descriptions. */
const MARKER = /^@(?:gitlab-component-helper|gch):\s*(?:(summary):\s*)?/i;

function isBanner(text: string): boolean {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.every((word) => BANNER_WORDS.has(word));
}

/** The comment lines above the content without their `#`. A line without a comment is `null`. */
function headerComments(text: string): Array<string | null> {
  const comments: Array<string | null> = [];
  for (const line of text.split(/\r\n|\r|\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('#')) comments.push(trimmed.replace(/^#+\s*/, ''));
    else if (trimmed === '' || trimmed === '---') comments.push(null);
    else break;
  }
  return comments;
}

/** The comment at `index` with the lines it wraps onto: those that go on in lower case before the sentence ends. */
function unwrapped(comments: ReadonlyArray<string | null>, index: number): string {
  let sentence = comments[index] ?? '';
  for (let next = index + 1; next < comments.length; next++) {
    const line = comments[next];
    if (!line || /[.:!?]$/.test(sentence) || !/^\p{Ll}/u.test(line) || NOT_PROSE.test(line) || NOT_A_SENTENCE.test(line)) break;
    sentence += ` ${line}`;
  }
  return sentence;
}

/** The first comment above the content that describes the template, or `''`. */
function leadingComment(text: string): string {
  const comments = headerComments(text);
  let isLicense = false;
  for (const [index, comment] of comments.entries()) {
    if (comment === null) {
      isLicense = false;
      continue;
    }
    isLicense ||= LICENSE_TEXT.test(comment);
    if (isLicense) continue;

    const marker = MARKER.exec(comment);
    if (marker) {
      if (marker[1]) return comment.slice(marker[0].length).trim();
      continue;
    }
    if (!NOT_PROSE.test(comment) && !NOT_A_SENTENCE.test(comment) && !isBanner(comment)) return unwrapped(comments, index);
  }
  return '';
}

/**
 * @param text - The whole template.
 * @param specDescription - Its `spec:description`, when it has one.
 * @returns The description, or `''` when the template has none.
 */
export function readTemplateDescription(text: string, specDescription: string | undefined): string {
  return specDescription?.trim() || leadingComment(text);
}

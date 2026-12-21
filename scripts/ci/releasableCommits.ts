/**
 * Decides whether the beta release job should bump the version (ADR-449).
 *
 * Only commits that change the product earn a beta version: `feat`, `fix`, `perf`, `revert`, or any type marked
 * breaking (`type!:` or a `BREAKING CHANGE:` footer). Chore, docs, ci, test and similar commits wait on beta until
 * one of those lands. The range is every first-parent commit on HEAD since the last `chore(release):` commit.
 *
 * Usage: `npx tsx scripts/ci/releasableCommits.ts`. Prints the verdict and, under GitHub Actions, writes
 * `release=true|false` to `$GITHUB_OUTPUT`.
 */

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

export interface Commit {
  readonly subject: string;
  readonly body: string;
}

const RELEASE_TYPE = /^(feat|fix|perf|revert)(\([^)]*\))?!?:\s/;
const BREAKING_SUBJECT = /^[a-z]+(\([^)]*\))?!:\s/;
const BREAKING_FOOTER = /^BREAKING[ -]CHANGE:\s/m;

export function isReleasable(commit: Commit): boolean {
  return RELEASE_TYPE.test(commit.subject)
    || BREAKING_SUBJECT.test(commit.subject)
    || BREAKING_FOOTER.test(commit.body);
}

const FIELD = '\x1f';
const RECORD = '\x1e';

function git(args: readonly string[]): string {
  return execFileSync('git', args, { encoding: 'utf8' });
}

/** First-parent commits since the last release bump, newest first. All of history when there is no bump yet. */
export function commitsSinceLastRelease(): Commit[] {
  const last = git(['log', '--first-parent', '-1', '--format=%H', '--grep=^chore(release):']).trim();
  const range = last ? `${last}..HEAD` : 'HEAD';
  return git(['log', '--first-parent', `--format=%s${FIELD}%b${RECORD}`, range])
    .split(RECORD)
    .map((raw) => raw.replace(/^\n/, ''))
    .filter((raw) => raw.length > 0)
    .map((raw) => {
      const [subject = '', body = ''] = raw.split(FIELD);
      return { subject, body };
    });
}

export function main(): number {
  const commits = commitsSinceLastRelease();
  const trigger = commits.find(isReleasable);
  const release = trigger !== undefined;
  console.log(release
    ? `release: '${trigger.subject}' changes the product`
    : `no release: none of the ${commits.length} commit(s) since the last bump is feat, fix, perf, revert or breaking`);
  const output = process.env.GITHUB_OUTPUT;
  if (output) appendFileSync(output, `release=${release}\n`);
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

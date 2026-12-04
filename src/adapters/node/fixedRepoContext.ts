/**
 * A repository lookup that answers from known values, such as a GitLab CI job's `CI_SERVER_HOST` and
 * `CI_PROJECT_PATH`, and asks the fallback only when they're incomplete.
 */

import type { RepoContextPort, RepoRemoteContext } from '../../core/referenceResolver';

/**
 * Builds a repository lookup from known values.
 *
 * @param known - Host, project path and commit, any of which may be missing.
 * @param fallback - The lookup to use when `known` lacks the host or project path.
 * @returns A lookup answering `known` for every file, or `fallback` itself.
 */
export function createFixedRepoContext<F>(known: RepoRemoteContext, fallback: RepoContextPort<F>): RepoContextPort<F> {
  if (!known.gitlabInstance || !known.projectPath) return fallback;
  const context: RepoRemoteContext = {
    gitlabInstance: known.gitlabInstance,
    projectPath: known.projectPath,
    ...(known.commitSha ? { commitSha: known.commitSha } : {}),
  };
  return {
    remoteContext: async () => ({ ...context }),
    nonGitLabRemote: async () => null,
  };
}

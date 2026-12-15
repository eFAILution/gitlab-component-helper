/**
 * A repository lookup that answers from known values, such as a GitLab CI job's `CI_SERVER_HOST` and
 * `CI_PROJECT_PATH`, for the files they describe, and asks the fallback for every other file.
 */

import type { RepoContextPort, RepoRemoteContext } from '../../core/referenceResolver';

/**
 * Builds a repository lookup from known values.
 *
 * @param known - Host, project path and commit, any of which may be missing.
 * @param fallback - The lookup for files `known` doesn't describe, and for every file when `known` lacks the host or
 *   project path.
 * @param describes - Whether `known` describes a file's repository.
 * @returns A lookup answering `known` for the files it describes, or `fallback` itself.
 */
export function createFixedRepoContext<F>(
  known: RepoRemoteContext,
  fallback: RepoContextPort<F>,
  describes: (file: F) => boolean,
): RepoContextPort<F> {
  if (!known.gitlabInstance || !known.projectPath) return fallback;
  const context: RepoRemoteContext = {
    gitlabInstance: known.gitlabInstance,
    projectPath: known.projectPath,
    ...(known.commitSha ? { commitSha: known.commitSha } : {}),
  };
  return {
    remoteContext: async (file) => (describes(file) ? { ...context } : fallback.remoteContext(file)),
    nonGitLabRemote: async (file) => (describes(file) ? null : fallback.nonGitLabRemote(file)),
  };
}

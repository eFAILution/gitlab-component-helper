# Releasing

`beta` and `main` release differently. `beta` cuts a pre-release version on every push and publishes it to the Marketplace when you dispatch **Publish Beta**. `main` does both in one manual **Release** workflow. Both workflows also stage the `gitlab-ci-check` CLI on npm; see [npm](#npm-gitlab-ci-check-cli).

> There is **no `semantic-release`** in this project (it isn't a dependency). Version/changelog automation is [release-it](https://github.com/release-it/release-it).

## Branch & version convention

The minor-version parity encodes the channel, and release-it and the publish workflows enforce it:

| Branch | Channel | Minor | Example |
|--------|---------|-------|---------|
| `beta` | pre-release | **odd** | `0.15.x` |
| `main` | stable | **even** | `0.16.x` |

A beta line (`0.15.x`) promotes to the next even stable minor (`0.16.0`) when it's released from `main`.

## Stable releases (`main`)

1. Merge the `beta` → `main` release PR.
2. Wait for **CI** and **Security Hardening** to pass on that push to `main`.
3. GitHub → **Actions** → **Release** → **Run workflow** on `main`. Or: `gh workflow run release.yml --ref main`.
4. Approve the `publish-main` deployment when GitHub asks.

[`.github/workflows/release.yml`](../.github/workflows/release.yml) has four jobs:

- **verify** stops unless CI and Security Hardening both succeeded on the exact commit being released. It doesn't run the tests again.
- **release** stops if HEAD is already a `chore(release):` commit, runs `npm audit --omit=dev --audit-level=high`, then runs `release-it --config .release-it.json --ci`. `.release-it/vscode-version.js` picks the version: the next even minor after an odd `beta` one, or a patch when `main` is already on an even minor. `ignoreRecommendedBump` keeps the changelog on that same version. The job then updates `package.json`, `packages/cli/package.json`, `CHANGELOG.md` and the version the CLI README's component template pins, packages the `.vsix` and the CLI, pushes a `chore(release): <version> [skip ci]` commit and tag, and creates the GitHub Release with the `.vsix` attached. The job uploads the `.vsix` and the CLI package as artifacts.
- **publish** runs in the protected `publish-main` environment and publishes that same `.vsix` with `vsce publish --packagePath`. If it fails, re-run only this job. The version, tag and GitHub Release already exist.
- **publish-npm** stages the CLI on npm. See [npm](#npm-gitlab-ci-check-cli).

A push to `main` never cuts a release. Why ([ADR-391](../.ai/decisions/ADR-391.yaml)):

- GitHub skips every workflow on a push whose commit message contains `[skip ci]` anywhere. The `beta` → `main` merge commit can list `beta`'s `chore(release): ... [skip ci]` commits in its body, which silently skipped 0.22.0.
- Back-to-back pushes to `main` raced for the same version, and the losing run's rollback deleted the winner's tag.
- The tests already ran on the PR and on the push to `main`. Running them again before releasing and again before publishing only re-tested a version bump.

The workflow's `concurrency` group queues a second dispatch instead of racing it.

## Pre-releases (`beta`)

- **Versioning:** on every push to `beta`, the `release` job in [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs `release-it --config .release-it.beta.json --ci` after the test suites pass. It commits the version bump but doesn't tag or create a GitHub Release.
- **Publishing:** GitHub → **Actions** → **Publish Beta** → **Run workflow** on `beta`, entering the exact version (it must match `package.json`, `packages/cli/package.json` and `packages/mcp/package.json`). It checks the branch, the version, that HEAD is a `chore(release):` commit, the test suite, `npm audit --omit=dev --audit-level=high`, a gitleaks scan, and the odd minor in a `verify` job. Then `vsce publish --pre-release` runs in the protected `publish-beta` environment.

## npm (`gitlab-ci-check` CLI and `gitlab-component-helper` MCP server)

Two packages go to npm with the extension's version: [`packages/cli`](../packages/cli) (`gitlab-ci-check`) and [`packages/mcp`](../packages/mcp) (`gitlab-component-helper`, the MCP server). They are separate so each keeps its own dependencies and blast radius. release-it's `after:bump` hook sets both `package.json` files before it packages the `.vsix`, so the `chore(release):` commit carries all three. The same dispatches that publish the extension stage both packages on npm, each in its own job (`publish-npm` for the CLI, `publish-npm-mcp` for the MCP server):

- **Beta:** **Publish Beta**'s `publish-npm` and `publish-npm-mcp` jobs, with the `beta` dist-tag. A `build-cli` job builds both bundles with `npm ci --ignore-scripts`, without the npm token, and hands each over as an artifact.
- **Stable:** **Release**'s `publish-npm` and `publish-npm-mcp` jobs, with the `latest` dist-tag, from the bundles the `release` job built.

Each job runs `npm stage publish --provenance` in the `publish-beta` or `publish-main` environment, and a maintainer approves the staged version on npmjs.com before it's installable. The npm and Marketplace jobs don't wait for each other, so each can be re-run alone. `npm view` can't see a staged version until it's approved, so re-running an npm job that succeeded stages the version again; reject the duplicate on npmjs.com. All three share one version, so every dispatch stages both packages even when only one of them, or only the extension, changed. Reject the staged version of a package that didn't change; npm doesn't mind gaps between versions.

The jobs authenticate with npm [trusted publishing](https://docs.npmjs.com/trusted-publishers), so there is no npm token. `npm stage` needs npm 11.15.0 or later, so the jobs pin Node 24.24.0, which bundles npm 11.21.3.

One-time setup on npmjs.com: add two trusted publishers to each package (`gitlab-ci-check` and `gitlab-component-helper`), both GitHub Actions in repository `eFAILution/gitlab-component-helper`: workflow `publish-beta.yml` with environment `publish-beta`, and workflow `release.yml` with environment `publish-main`. A trusted publisher expires if it hasn't staged or published within 2 days, so add each one just before its workflow first runs.

## Local tooling

The `npm run release:*` scripts and `scripts/` helpers (release-it wrappers plus `scripts/manual-release.js`) exist for local dry-runs and recovery. For example, `npm run release:main:dry` previews the next version and changelog without pushing. Day to day, the workflows above handle versioning. Reach for these only to verify or to bump manually.

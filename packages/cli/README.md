# gitlab-ci-check

`gitlab-ci-check` runs the [GitLab Component Helper](https://marketplace.visualstudio.com/items?itemName=eFAILution.gitlab-component-helper) VS Code extension's checks over GitLab CI files from the command line, so a pipeline can fail on component and script problems before they reach `main`. It needs Node.js 22 or later.

## Checks

| Check | Finds |
|---|---|
| `inputs` | Unknown inputs, missing required inputs, values an input doesn't accept, `https://` in component paths, unresolved variables, components that can't be fetched |
| `local-includes` | Missing `local:` include files, and unknown or missing inputs for them |
| `versions` | Components pinned to an `X.Y.Z` version that has a newer stable release |
| `scripts` | ShellCheck findings in `before_script`, `script` and `after_script`, with the same GitLab-aware filtering as the editor |

All four run by default. `--checks inputs,scripts` runs only those. A check named in `--checks` runs even when its setting (`versionCheck.enabled`, `shellcheck.enabled`) is off, and fails the run if it can't run.

## Run it in GitLab CI

Save this [CI/CD component](https://docs.gitlab.com/ci/components/) as `templates/gitlab-ci-check.yml` in a component project:

```yaml
spec:
  inputs:
    job-name:
      description: Name of the job.
      default: gitlab-ci-check
    stage:
      description: Stage the job runs in.
      default: quality
    image:
      description: Image with Node.js 22 or later.
      default: node:22.23.5-trixie
    gitlab-ci-check-version:
      description: gitlab-ci-check version on npm.
      # renovate: datasource=npm depName=gitlab-ci-check
      default: 0.26.0
    shellcheck-version:
      description: ShellCheck release to install.
      default: v0.12.0
    shellcheck-checksum:
      description: SHA-256 the ShellCheck archive must have. Empty uses the built-in one, which only the CLI's default ShellCheck version has.
      default: ''
    fail-on:
      description: Lowest severity that fails the job.
      options: [error, warning, information]
      default: error
    code-quality-report:
      description: Path of the Code Quality report.
      default: gl-code-quality-report.json
    args:
      description: More options and paths, such as "--checks inputs,scripts 'ci/**/*.yml'".
      default: ''
---
"$[[ inputs.job-name ]]":
  stage: $[[ inputs.stage ]]
  image: $[[ inputs.image ]]
  variables:
    npm_config_cache: $CI_PROJECT_DIR/.cache/npm
    GCH_CACHE_DIR: $CI_PROJECT_DIR/.cache/gitlab-ci-check
  cache:
    key: $[[ inputs.job-name ]]-$[[ inputs.gitlab-ci-check-version ]]-$[[ inputs.shellcheck-version ]]
    paths:
      - .cache/
  script:
    - |
      npx --yes "gitlab-ci-check@$[[ inputs.gitlab-ci-check-version ]]" \
        --install-shellcheck \
        --shellcheck-version "$[[ inputs.shellcheck-version ]]" \
        --shellcheck-checksum "$[[ inputs.shellcheck-checksum ]]" \
        --fail-on $[[ inputs.fail-on ]] \
        --code-quality-output-file "$[[ inputs.code-quality-report ]]" \
        $[[ inputs.args ]]
  artifacts:
    when: always
    reports:
      codequality: $[[ inputs.code-quality-report ]]
```

Then include it in a project's `.gitlab-ci.yml`:

```yaml
include:
  - component: $CI_SERVER_FQDN/my-group/ci-components/gitlab-ci-check@1.0.0
    inputs:
      fail-on: warning
```

The image, the CLI and ShellCheck are pinned, so a new release can't change the job's results. `--install-shellcheck` downloads ShellCheck from its GitHub releases for the runner's platform, so the image needs no ShellCheck. The CLI checks the archive's SHA-256 on every run, so a tampered cache is downloaded again. It has the checksums for its default ShellCheck version built in; any other version needs `shellcheck-checksum` (see [Another ShellCheck version](#another-shellcheck-version)). The cache keeps the npm download, the ShellCheck archive and fetched component specs between pipelines; its key changes with any pinned version.

Inside a job the CLI reads `CI_SERVER_HOST`, `CI_PROJECT_PATH` and `CI_COMMIT_SHA`, so `$CI_SERVER_FQDN/$CI_PROJECT_PATH/...` component paths expand, and components on your GitLab instance can be fetched without more configuration.

Fetching components needs a token with `read_api`. Add it as a masked CI/CD variable named `GITLAB_TOKEN` (for gitlab.com, or with `GITLAB_HOST` for another instance) or `GCH_TOKEN_<HOST>`, for example `GCH_TOKEN_GITLAB_EXAMPLE_COM`. `CI_JOB_TOKEN` is not used. Without ShellCheck installed, the other checks still run and the CLI notes that script checks were skipped.

### Get updates from Renovate

The `# renovate:` comment in the template marks the CLI version. [Renovate](https://docs.renovatebot.com/) opens a merge request for each new release once the component project's `renovate.json` tells it to read those comments:

```json
{
  "customManagers": [
    {
      "customType": "regex",
      "managerFilePatterns": ["/^templates/.+\\.ya?ml$/"],
      "matchStrings": [
        "# renovate: datasource=(?<datasource>\\S+) depName=(?<depName>\\S+)\\s+default: (?<currentValue>\\S+)"
      ]
    }
  ]
}
```

### Another ShellCheck version

The CLI only has checksums built in for its default ShellCheck version. To install another, pass `--shellcheck-checksum` (the component's `shellcheck-checksum` input) with the SHA-256 of that release's `.tar.gz` for the runner's platform. Most runners are `linux.x86_64`; ARM runners are `linux.aarch64`.

GitHub records a SHA-256 for every release file. On the [ShellCheck releases page](https://github.com/koalaman/shellcheck/releases), open the release and expand **Assets**: each file shows its `sha256:` digest. The CLI takes it with or without that prefix.

## Run it elsewhere

```sh
npx gitlab-ci-check                                  # every GitLab CI file under the current directory
npx gitlab-ci-check 'ci/**/*.yml' '!ci/legacy/**'     # files picked by glob
```

Components on a self-hosted GitLab need that host allowed, since a host named only in repository files is never contacted. Outside a GitLab job, pass it yourself:

```sh
npx gitlab-ci-check --server-host gitlab.example.com --token gitlab.example.com=<token>
```

`--server-host` trusts the host and expands `$CI_SERVER_FQDN` and `$CI_SERVER_HOST` to it. A `GCH_TOKEN_GITLAB_EXAMPLE_COM` environment variable works in place of `--token`. Without the host allowed, a component on it is reported as not contacted instead of fetched. In a GitLab job, `CI_SERVER_HOST` is already set, so your own instance needs neither option. If your instance uses a custom port, write it in both: `gitlab.example.com:8443`. In a job, the port comes from `CI_SERVER_FQDN`.

## Files

With no paths, the CLI checks every GitLab CI file under `--root`: `.gitlab-ci.yml`, `*.gitlab-ci.yml`, files under `.gitlab/`, and anything matching the `additionalFileGlobs` setting. `node_modules`, `vendor`, `.git` and build output folders are skipped.

Paths are relative to `--root`, or absolute. A path or glob outside `--root` is read from its own project (the nearest folder above it with `.git`), so its local includes resolve there, and its findings show the absolute path.

- A file is checked whatever its name.
- A directory is searched for GitLab CI files.
- A glob checks every file it matches, whatever its name. Quote globs so the shell doesn't expand them first. A glob only enters a skipped folder such as `dist` or `vendor` when it names it, as in `'dist/**/*.yml'`.
- A path or glob starting with `!` leaves out what it matches.

A path or glob that matches nothing is an error.

## Output and exit codes

The output follows ESLint's `stylish` layout and prints nothing when there are no problems:

```text
.gitlab-ci.yml
   2:1   error    Missing required input 'region' for local include 'deploy.yml'.  missing-required-input
   4:7   warning  Unknown input 'regoin' for local include 'deploy.yml'.           unknown-input
  11:12  warning  missing_value is referenced but not assigned.                    SC2154

✖ 3 problems (1 error, 2 warnings, 0 info)
```

Colour is on when stdout is a terminal. `--color` turns it on in CI logs, and `--no-color` turns it off. Without either, `FORCE_COLOR` and `NO_COLOR` work as they do for Node: `FORCE_COLOR` set to `1`, `2`, `3`, `true` or nothing turns colour on, any other value (such as `0`) turns it off, and it wins over `NO_COLOR`. An empty `NO_COLOR` is ignored.

`--code-quality-output-file <file>` also writes a [GitLab Code Quality](https://docs.gitlab.com/ci/testing/code_quality/) report, for the merge request widget. Its paths are relative to the repository holding `--root`, and a finding keeps its fingerprint when lines above it change.

| Exit code | Meaning |
|---|---|
| `0` | No finding at or above `--fail-on` |
| `1` | At least one finding at or above `--fail-on` (default `error`) |
| `2` | Usage error: a bad option, a path that matches nothing, ShellCheck missing or not executable when `scripts` was asked for, or a `--shellcheck-version` other than the default without `--shellcheck-checksum` |
| `3` | Internal error, a file that couldn't be read, or `--install-shellcheck` couldn't download or verify ShellCheck |
| `4` | With `--strict`: no finding at or above `--fail-on`, but a check couldn't run in full |

Notes on what couldn't be checked go to stderr: a request that failed, a host the CLI wasn't allowed to contact, a version lookup that failed, ShellCheck failing or skipped, or the file cap reached. They don't change the exit code unless you pass `--strict`, so a GitLab outage doesn't fail every merge request by default.

## Options

Each environment variable the CLI reads has an option. The option wins when both are set.

| Option | Environment variable | Meaning |
|---|---|---|
| `--root <dir>` | | Project root. Default: the working directory |
| `--checks <list>` | | Comma-separated checks to run |
| `--fail-on <severity>` | | `error` (default), `warning` or `information` |
| `--code-quality-output-file <file>` | | Also write a Code Quality report to this file |
| `--strict` | | Exit 4 when a check couldn't run in full and nothing failed the run |
| `--color`, `--no-color` | `FORCE_COLOR`, `NO_COLOR` | Colour in the output |
| `--no-update-check` | `GCH_NO_UPDATE_CHECK`, `NO_UPDATE_NOTIFIER` | Don't look up a newer version on npm. Any non-empty value of either variable turns it off |
| `--config <json>` | `GCH_CONFIG_JSON` | Settings as JSON, keyed without the `gitlabComponentHelper.` prefix |
| `--log-level <level>` | `GCH_LOG_LEVEL` | `DEBUG`, `INFO`, `WARN` or `ERROR`, in any case, to stderr |
| `--cache-dir <dir>` | `GCH_CACHE_DIR` | Cache for component specs and installed ShellCheck. Default: `~/.cache/gitlab-component-helper/mcp` |
| `--trusted-hosts <hosts>` | `GCH_TRUSTED_HOSTS` | Comma-separated GitLab hosts the CLI may contact |
| `--tokens-json <json>` | `GCH_TOKENS_JSON` | Tokens as `{"<host>": "<token>"}` |
| `--token <host=token>` | | A token for one host. Repeatable |
| `--token-hosts <hosts>` | `GCH_TOKEN_HOSTS` | Hosts `GCH_TOKEN_<HOST>` variables may bind to |
| `--gitlab-token <token>` | `GITLAB_TOKEN` | Token for `--gitlab-host` |
| `--gitlab-host <host>` | `GITLAB_HOST` | Host for `--gitlab-token`. Default: gitlab.com |
| `--server-host <host>` | `CI_SERVER_HOST` | This project's GitLab host: trusted, and used to expand `$CI_SERVER_*` |
| `--project-path <path>` | `CI_PROJECT_PATH` | Used to expand `$CI_PROJECT_*` |
| `--commit-sha <sha>` | `CI_COMMIT_SHA` | Used to expand `$CI_COMMIT_SHA` |
| `--shellcheck-path <path>` | | ShellCheck binary. Default: `shellcheck` on `PATH` |
| `--install-shellcheck` | | Download ShellCheck into the cache directory and run it instead of one on `PATH`. Linux and macOS, x86_64 and arm64 |
| `--shellcheck-version <version>` | | ShellCheck release to install. Default: `v0.12.0`. Any other version needs `--shellcheck-checksum`. Implies `--install-shellcheck` |
| `--shellcheck-checksum <sha256>` | | SHA-256 the release archive for this platform must have. Default: built in for `v0.12.0`. Implies `--install-shellcheck` |
| `--shellcheck-shell <dialect>` | | `sh`, `bash` (default), `dash`, `ksh` or `busybox` |
| `--shellcheck-severity <level>` | | Lowest ShellCheck level reported: `error`, `warning` (default), `info` or `style` |
| `--shellcheck-exclude <codes>` | | ShellCheck codes to ignore, e.g. `SC2086,SC2154` |
| `--known-variables <names>` | | CI/CD variables set outside the file, as names or globs, so ShellCheck doesn't report them as unassigned |

`GCH_TOKEN_<HOST>` variables are read too. The host is upper-cased with `.`, `-` and `:` turned into `_`.

Prefer masked CI/CD variables to `--token`, `--tokens-json` or `--gitlab-token` on the command line, where a token can show in job logs and process lists. The CLI removes token variables from its environment as it starts, so ShellCheck and git never see them, and it never prints a token.

## Updates

When a newer version is on npm, the CLI prints one line on stderr after the results:

```
gitlab-ci-check 0.28.0 is out (you have 0.26.0). Run: npm install -g gitlab-ci-check@latest
```

The command matches how you started the CLI: `npx gitlab-ci-check@latest` under `npx`, `npm install -D gitlab-ci-check@latest` in a package script, `npm install -g gitlab-ci-check@latest` otherwise.

- It shows once per version, with a reminder after a week.
- It never runs in CI (`CI` set to anything but `0` or `false`), or when stdout or stderr isn't a terminal. In a job log you see nothing.
- It asks registry.npmjs.org for the `latest` tag at most about once a day, and waits at most half a second for the answer. The request carries nothing about you, your project or your files.
- It never changes the exit code. If the lookup fails, the CLI says nothing and tries again in an hour.
- Turn it off with `--no-update-check`, or set `GCH_NO_UPDATE_CHECK` or `NO_UPDATE_NOTIFIER` to any non-empty value.

## Settings in the repository

A `.gitlab-component-helper.json` file at the root (or `gitlabComponentHelper.*` entries in `.vscode/settings.json`) can set the catalog and checking settings: `componentSources`, `additionalFileGlobs`, `versionCheck.*`, `versionPreferences`, `discovery.*`, and `shellcheck.enabled`, `.shell`, `.severity`, `.exclude` and `.knownVariables`.

```json
{
  "shellcheck.shell": "sh",
  "shellcheck.exclude": ["SC2086"],
  "shellcheck.knownVariables": ["DEPLOY_*"]
}
```

A repository can't set `shellcheck.path`, tokens, or which hosts the CLI contacts. A host named only in repository files is never contacted: allow it with `--trusted-hosts`, `--server-host` or a token. Options and `--config` override the files.

## Develop

Run the CLI from source with `npm run cli -- <options>`. npm runs it from the repository root, so pass `--root` to check another project. `npm run compile` builds the published bundle, `packages/cli/dist/cli.js`.

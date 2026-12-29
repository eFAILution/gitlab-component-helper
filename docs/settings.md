# Settings

You can change every setting in the Settings UI under **GitLab Component Helper**, or in `settings.json`.

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `gitlabComponentHelper.componentSources` | array | OpenTofu, SAST and secret detection from `gitlab.com/components` | GitLab repositories with reusable components. Your list replaces the default one. Each item takes `name`, `path`, `gitlabInstance`, `type` (`project` by default, or `group`), and optionally a `discovery` block or a `tagPattern` (see the advanced guides). |
| `gitlabComponentHelper.additionalFileGlobs` | array | `[]` | Extra GitLab CI file globs, merged with the built-in defaults. Patterns match at any depth (e.g. `ci/*.yml` → `**/ci/*.yml`). |
| `gitlabComponentHelper.versionCheck.enabled` | boolean | `true` | Warn when a component pinned to a semantic version has a newer stable release. Checked on open/save. |
| `gitlabComponentHelper.versionCheck.severity` | string | `information` | Severity of the "newer version available" diagnostic. One of `warning`, `information`. |
| `gitlabComponentHelper.codeLens.enabled` | boolean | `true` | Show a code lens above each component include with its name, an update to the latest version, a details link, and a count of missing required inputs. |
| `gitlabComponentHelper.mcp.enabled` | boolean | `false` | Offer the bundled [MCP server](mcp.md) to Copilot Chat and other in-editor AI clients. When one starts it, it gets your workspace folders and the tokens for your user-level instances. Application scope only. |
| `gitlabComponentHelper.versionPreferences` | object | `{}` | Version offered per component, keyed by `<instance>/<project path>/<component>`: a version, or `~latest` for the highest stable version. Set via **Set as Default Version** or **Always Use Latest** in the Component Browser. |
| `gitlabComponentHelper.shellcheck.enabled` | boolean | `true` | Lint CI script blocks with ShellCheck. Skipped when ShellCheck isn't installed. |
| `gitlabComponentHelper.shellcheck.path` | string | `""` | Path to the `shellcheck` binary; empty uses `PATH`. User or machine settings only. |
| `gitlabComponentHelper.shellcheck.shell` | string | `bash` | Dialect to check against. One of `sh`, `bash`, `dash`, `ksh`, `busybox`. |
| `gitlabComponentHelper.shellcheck.severity` | string | `warning` | Minimum severity reported. One of `error`, `warning`, `info`, `style`. |
| `gitlabComponentHelper.shellcheck.exclude` | array | `[]` | ShellCheck codes to ignore, e.g. `["SC2086"]`. |
| `gitlabComponentHelper.shellcheck.knownVariables` | array | `[]` | Variables set outside the file (project/group settings), as names or globs, e.g. `["deploy_*"]`. |
| `gitlabComponentHelper.cacheTime` | number | `3600` | Component cache lifetime, in seconds. |
| `gitlabComponentHelper.logLevel` | string | `ERROR` | Logging level. One of `DEBUG`, `INFO`, `WARN`, `ERROR`. |
| `gitlabComponentHelper.autoShowOutput` | boolean | `false` | Show the output channel automatically when the log level changes. |
| `gitlabComponentHelper.httpTimeout` | number | `10000` | HTTP request timeout, in milliseconds. |
| `gitlabComponentHelper.retryAttempts` | number | `3` | Retry attempts for failed HTTP requests. |
| `gitlabComponentHelper.batchSize` | number | `5` | Components processed in parallel per batch. |
| `gitlabComponentHelper.discovery.templateRoots` | array | `["templates"]` | Directories scanned for components (up to 5). See [discovery tuning](discovery.md). |
| `gitlabComponentHelper.discovery.maxDepth` | number | `1` | Subdirectory depth to recurse under each root. Range `0`–`3`. |
| `gitlabComponentHelper.discovery.filePatterns` | array | `["*.yml", "*.yaml"]` | Filename globs for template files (filename only, no path globs). |
| `gitlabComponentHelper.discovery.templateFileNames` | array | `["template.yml", "template.yaml"]` | Filenames recognised inside per-component subfolders. |
| `gitlabComponentHelper.gitlabToken` | string | `""` | **Deprecated.** Stores tokens in plain text. Use **GitLab Components: Add Component Project/Group** instead. |

## Choose a default version for a component

Completion and the Component Browser offer the same default for each component: the highest semantic version, falling back to `main` or `master` when the project has no releases.

To change that, open the Component Browser, load a component's versions, and right-click the version dropdown:

- **Set as Default Version** pins the version you picked.
- **Always Use Latest** always offers the highest stable version.

Choosing one replaces the other. The choice is saved in `gitlabComponentHelper.versionPreferences` in your user settings, keyed by `<instance>/<project path>/<component>`, with `~latest` meaning Always Use Latest. You can edit or clear it there. A workspace entry for the same component wins over your user setting.

## Debugging commands

`gitlab-component-helper.debugCache`, `gitlab-component-helper.showPerformanceStats` and `gitlab-component-helper.testProviders` aren't in the Command Palette. Bind them to a key to run them.

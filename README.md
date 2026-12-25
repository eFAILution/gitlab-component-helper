<p align="center">
  <img src="images/icon.png" alt="GitLab Component Helper" width="112">
</p>

<h1 align="center">GitLab Component Helper</h1>

<p align="center">
  <strong>Autocomplete, inline docs, and a component browser for GitLab CI/CD, right in VS Code.</strong><br>
  Works with gitlab.com and self-hosted GitLab, public or private.
</p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=eFAILution.gitlab-component-helper"><img src="https://vsmarketplacebadges.dev/version-short/eFAILution.gitlab-component-helper.svg" alt="Marketplace version"></a>
  <a href="https://marketplace.visualstudio.com/items?itemName=eFAILution.gitlab-component-helper"><img src="https://vsmarketplacebadges.dev/installs-short/eFAILution.gitlab-component-helper.svg" alt="Installs"></a>
  <a href="https://www.npmjs.com/package/gitlab-ci-check"><img src="https://img.shields.io/npm/v/gitlab-ci-check?label=gitlab-ci-check" alt="gitlab-ci-check on npm"></a>
  <a href="https://www.npmjs.com/package/gitlab-component-helper"><img src="https://img.shields.io/npm/v/gitlab-component-helper?label=MCP%20server" alt="gitlab-component-helper MCP server on npm"></a>
  <a href="https://github.com/eFAILution/gitlab-component-helper/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/eFAILution/gitlab-component-helper/ci.yml?branch=main&label=CI" alt="CI status"></a>
  <a href="https://github.com/eFAILution/gitlab-component-helper/blob/main/LICENSE"><img src="https://img.shields.io/github/license/eFAILution/gitlab-component-helper" alt="MIT license"></a>
  <a href="https://github.com/eFAILution/AICaC"><img src="https://img.shields.io/badge/AICaC-Comprehensive-success.svg" alt="AICaC"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#features">Features</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="#commands">Commands</a> ·
  <a href="#settings-reference">Settings</a> ·
  <a href="#troubleshooting">Troubleshooting</a>
</p>

![Searching the Component Browser and moving through it with the keyboard](images/screenshots/browser-keyboard.gif)

[GitLab CI/CD components](https://docs.gitlab.com/ci/components/) make pipelines reusable, but writing them means jumping between your editor, the catalog, and each component's docs to find the right path, version, and inputs. This extension brings all of that into the file you're editing.

## See it in action

Pick inputs in the details panel and watch the YAML it will insert update as you go.

![The details panel previewing the YAML as inputs change](images/screenshots/details-preview.gif)

Hover a component for its inputs, an update link, and a way into the details panel.

![Hovering a component, with Update, Details and Open in GitLab actions](images/screenshots/hover.png)

Completion shows each component's version and project, and marks the latest version and the one already in the file.

![Completion offering components and versions](images/screenshots/completion.png)

A mistyped input gets a "Did you mean" and a one-click rename. The status bar counts components and updates.

![Diagnostics on a mistyped input, with a ranked rename](images/screenshots/diagnostics.png)

## Quick start

[![AICaC](https://img.shields.io/badge/AICaC-Comprehensive-success.svg)](https://github.com/eFAILution/AICaC)


1. Install **GitLab Component Helper** from the Extensions view, or run `code --install-extension eFAILution.gitlab-component-helper`.
2. Open a `.gitlab-ci.yml` and type `component:`. Suggestions come with versions already filled in.
3. Hover any component URL to read its docs and inputs.
4. Run **GitLab Components: Browse Components** from the Command Palette to explore everything your sources offer.

Want your own components in the list? Run **GitLab Components: Add Component Project/Group** and point it at a project or group. A token is only needed for private ones.

Using Copilot Chat? Turn on `gitlabComponentHelper.mcp.enabled` and let the agent [fix your components](#let-copilot-fix-your-components-beta).

## Features

### Browse and insert

The Component Browser lists every component from your configured projects and groups, on any GitLab instance. Search to filter, pick a version, and insert it, with its inputs stubbed out if you want them. It works from the keyboard:

| Key | What it does |
| --- | --- |
| `↑` `↓` | Move between rows |
| `→` `←` | Expand or collapse a source |
| `Home` `End` | Jump to the first or last row |
| `Enter` | Insert the focused component (or expand a source) |
| `Space` | Open the component's details |
| `V` | Choose a version for the focused component |

The details panel shows a component's inputs, with a live **Will insert** preview of the exact YAML as you change them, and a copy button. A **Raw YAML** toggle shows the original template. **Details** on a hover opens the same panel.

### Complete as you type

Context-aware completion for component paths, versions, and input names. GitLab CI/CD variables such as `$CI_SERVER_FQDN` and `$CI_PROJECT_PATH` are resolved in component URLs.

- Version completion after `@` lists the newest versions first, marks the latest stable release and any version already used in the file, and preselects the one a plain insert would pin.
- Picking a component inserts it with an `inputs:` block, each required input as a tab stop, when the include has none yet.

![Autocompleting a component and picking its version](https://github.com/user-attachments/assets/84e9a936-ed33-471b-8f59-5e8126b23577)

### Docs on hover

Hover a component to see its description, inputs, defaults, and version status. If a component has no description of its own, the opening paragraph of its `README.md` stands in. The hover ends with actions: **Update to `X.Y.Z`** when a newer stable release exists and **Details** to open the details panel. Ctrl+click (Cmd+click on macOS) the component to open its template on GitLab. When the template file isn't known yet, the hover adds **Open in GitLab** for the project page instead.

![Hovering a component and one of its inputs](https://github.com/user-attachments/assets/4c945758-e077-4890-8285-cf69dfb16891)

### Inputs that check themselves

Inputs are checked as you type. Unknown names, missing required inputs and values an input doesn't accept (wrong type, not in `options`, no match for `regex`) get flagged, with Quick Fixes to add what's missing. A mistyped input name gets the closest matches as ranked rename suggestions, best first. A component path written with `https://` is flagged too, since GitLab rejects it, with a Quick Fix that removes the scheme.

- **Fix all** applies every clear-cut fix in the file at once: renames with a single obvious match, a `https://` dropped from a component path, and placeholders for missing required inputs. It never bumps versions. To run it on save, add this to your settings:

  ```json
  "editor.codeActionsOnSave": { "source.fixAll.gitlabComponents": "explicit" }
  ```

- A **status bar** item counts the components in the current CI file and how many have updates. Click it to update them all.
- A **code lens** above each include shows the component name, **Update to `X.Y.Z`**, **Details**, and how many required inputs are missing. Turn it off with `gitlabComponentHelper.codeLens.enabled`.

```yaml
include:
  - component: gitlab.com/components/terraform@v1.0.0
    inputs:
      terraform_version: "1.5.0"
      workspace: "default"
```

![Fixing a mistyped input, then filling a local template's inputs](https://github.com/user-attachments/assets/97f44dd4-105b-4002-9bf5-8584cfee0940)

### Local includes too

`include: - local:` entries get the same hover, completion, and validation, as long as the target file declares a `spec.inputs` block.

```yaml
include:
  - local: "gitlab/templates/nx-test.yml"
    inputs:
      job_name: test-nightly
      job_type: nightly
```

### Stay on the latest version

When a component is pinned to a semantic version (`X.Y.Z`, optionally `v`-prefixed), the extension checks for a newer **stable** release:

- Hover shows `✓ up to date` or `⚠️ update available` next to your version.
- An outdated pin gets an information squiggle (change it with `gitlabComponentHelper.versionCheck.severity`) with an **Update to `X.Y.Z`** Quick Fix (`Ctrl+.` / `Cmd+.`).
- **GitLab Components: Update All Component Versions to Latest** bumps every outdated pin in the file at once.

![Updating an outdated pin with a Quick Fix, then updating the rest](https://github.com/user-attachments/assets/85ecce79-7187-42b3-9b97-c88437026e1c)

Floating refs (`main`, `latest`, `~latest`), partial pins (`1`, `1.2`), and commit SHAs are left alone, and pre-releases are never suggested. The check runs when a CI file is opened or saved and reuses the version cache.

<details>
<summary><strong>Choosing a default version per component</strong></summary>
<br>

Completion and the Component Browser offer the same default for each component: the highest semantic version, falling back to `main` or `master` when the project has no releases.

To change that, open the Component Browser, load a component's versions, and right-click the version dropdown:

- **Set as Default Version** pins the version you picked.
- **Always Use Latest** always offers the highest stable version.

Choosing one replaces the other. The choice is saved in `gitlabComponentHelper.versionPreferences` in your user settings, keyed by `<instance>/<project path>/<component>`, with `~latest` meaning Always Use Latest. You can edit or clear it there. A workspace entry for the same component wins over your user setting.

</details>

### Scripts read as shell

Job `before_script`, `script` and `after_script` blocks are coloured as shell, the way they would be in a `.sh` file, while the rest of the file keeps its YAML colours.

- Only job-level keys count, so a component input or a global variable named `script` stays YAML. So do `!reference` tags, aliases, and the `- ` and `|` markers.
- It works with VS Code's YAML grammar and with Red Hat's.
- Grammars can't see file names, so `script:` keys in other YAML files are coloured too.
- If [YAML with Script](https://marketplace.visualstudio.com/items?itemName=matthiesen-technology.yaml-with-script) is installed, its colouring wins. Disable it to use this one.

### Scripts checked with ShellCheck

Install [ShellCheck](https://www.shellcheck.net/) (`brew install shellcheck`, `apt install shellcheck` or `winget install koalaman.shellcheck`) and job scripts are checked as you edit. Findings appear in the Problems panel, each linked to its wiki page. Without ShellCheck you get one message, and linting is skipped.

The checks follow how GitLab runs jobs, so you don't get noise:

- Only job-level script keys are checked, not a component input named `script`.
- A job's `before_script` and `script` run in one shell, so variables set in `before_script` count. That's its own `before_script`, or one inherited through `extends`, from `default:` or the global one.
- Variables from `variables:`, `rules: variables:` and `parallel: matrix:` aren't reported as unassigned. List project or group CI/CD variables in `gitlabComponentHelper.shellcheck.knownVariables`.
- Comparing or testing an input, as in `if [ "$[[ inputs.mode ]]" == "fast" ]`, isn't reported, since GitLab fills the value in per pipeline.
- `!reference` tags and aliases are checked where they're defined.

To silence a finding, use the Quick Fix (`Ctrl+.` / `Cmd+.`). **Disable SC#### for this command** adds a `# shellcheck disable=` line above it, inside `|` blocks. **Ignore SC#### in workspace settings** adds the code to `gitlabComponentHelper.shellcheck.exclude`. Set `gitlabComponentHelper.shellcheck.shell` to match your job images (default `bash`).

### Private components

Add a private project or group with **GitLab Components: Add Component Project/Group**. You enter a token once per GitLab instance, and it's reused for everything on that instance.

- Tokens live in VS Code **SecretStorage**: encrypted, never in plain text or settings files.
- They're only sent to the instance you added them for.
- Use the **`read_api`** scope, on a user with at least **Reporter** access to the project.

> **Heads up:** the old `gitlabComponentHelper.gitlabToken` setting stores tokens in plain text and is deprecated. Re-add the source with the command above, then clear that field.

### Fast on big catalogs

Component data is cached (one hour by default) and API calls are batched, so large groups stay responsive. The extension does nothing on the network until you open a GitLab CI file or run a command that needs components, and the browser code loads only when you open it.

### Let Copilot fix your components (beta)

The extension includes an MCP server, so AI agents can check your components the same way the editor does. In Copilot Chat agent mode, the agent can find unknown or missing inputs and outdated versions, look up the exact inputs a component version takes, and apply the fixes. It can also suggest components for a new pipeline, but only from the sources in your own settings. Your editor's normal approval flow still applies.

It's off by default. To try it:

1. In your **user** settings, turn on `gitlabComponentHelper.mcp.enabled`.
2. Open Copilot Chat, switch to **Agent**, and check that **GitLab Component Helper** is enabled in the tools picker. VS Code may ask you to trust the server the first time.
3. Ask something like:
   - "Find and fix the GitLab CI component problems in this repo."
   - "What inputs does `gitlab.com/components/opentofu/full-pipeline@4.9.0` take, and which am I missing?"
   - "Are any of my components out of date?"
   - "Set up CI for this repo with our components."

| Tool | What the agent gets |
|------|---------------------|
| `validate_ci_file` | Unknown and missing inputs, outdated versions, and broken local includes, with suggested edits |
| `check_component_versions` | Outdated components and the version to move to |
| `get_component_spec` | A component's inputs at a version: type, required, default, allowed values, description |
| `list_component_versions` | Available versions and the latest stable one |
| `list_component_usages` | Every component and local include in a file or the workspace |
| `search_components` | Components from your sources that match plain words, with a short description and input names |
| `draft_component_include` | An `include:` entry pinned to the latest stable version, with required inputs filled in or marked `TODO: set value` |

The server only reads. It never edits files itself: it suggests edits and the agent applies them. It also keeps your tokens safe:

- Your tokens go to the server through a one-time private file that's deleted right away. They're never in tool results or logs.
- Tokens are only sent to GitLab instances from your user settings or saved tokens. A cloned repo can't add hosts.
- Files are only read inside your open workspace folders.

It also works with other MCP clients, like Claude Code and Cursor, through npm: `npx -y gitlab-component-helper`. See the [npm package](https://www.npmjs.com/package/gitlab-component-helper) to set it up with your own components, and the [MCP server guide](https://github.com/eFAILution/gitlab-component-helper/blob/main/docs/mcp.md) for everything else.

### Check CI files in your pipeline

The `gitlab-ci-check` command runs the same checks in CI: component inputs, local includes, component versions, and ShellCheck on job scripts. It fails the job on errors and writes a GitLab Code Quality report for the merge request widget.

The [CLI guide](https://www.npmjs.com/package/gitlab-ci-check) has a GitLab CI/CD component that runs it with pinned versions and caching. Save it in a component project, then include it:

```yaml
include:
  - component: $CI_SERVER_FQDN/my-group/ci-components/gitlab-ci-check@1.0.0
    inputs:
      fail-on: warning
```

See the [CLI guide](https://www.npmjs.com/package/gitlab-ci-check) for tokens, file selection and options.

## Configuration

Most people only need component sources. Add them with the command above, or in `settings.json`:

```jsonc
"gitlabComponentHelper.componentSources": [
  { "name": "OpenTofu Components", "path": "components/opentofu", "gitlabInstance": "gitlab.com" },
  { "name": "Internal CI Components", "path": "devops/ci-components", "gitlabInstance": "gitlab.company.com" }
]
```

CI files are recognised at `.gitlab-ci.yml`, `.gitlab-ci.yaml`, and anywhere under `.gitlab/`. Keep pipelines somewhere else? Add globs. They're merged with the defaults and match at any depth:

```jsonc
"gitlabComponentHelper.additionalFileGlobs": ["**/ci/*.yml", "**/pipelines/**/*.yaml"]
```

<details>
<summary><strong>Advanced setups</strong></summary>
<br>

- **[Component discovery tuning](https://github.com/eFAILution/gitlab-component-helper/blob/main/docs/discovery.md):** scan custom directories or depths for repos that pre-date the [GitLab components layout](https://docs.gitlab.com/ci/components/#directory-structure).
- **[Monorepo tag conventions](https://github.com/eFAILution/gitlab-component-helper/blob/main/docs/monorepo-tags.md):** scope per-component tags in a tag-per-component monorepo.

</details>

<details>
<summary><strong>Template header comments (for component authors)</strong></summary>
<br>

Add header comments to the top of a template to show consistent context in the Component Browser. Supported keys are `summary`, `usage`, and `note`.

```yaml
# @gitlab-component-helper: summary: Push a Helm chart to Sonic
# @gitlab-component-helper: usage: include + set SONIC_TARGET_* variables
# @gitlab-component-helper: note: Requires a protected ref for publish
```

- The short prefix `# @gch:` works too.
- Headers must come before any non-comment content.
- Multiple `note` lines are allowed.
- The section stays hidden when no header is present.

When a component or project has no description, the browser and hover use the opening paragraph of its `README.md`, checked next to the template first and then at the repository root.

</details>

## Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and type **GitLab Components**.

| Command | What it does |
| --- | --- |
| **Browse Components** | Explore and insert components from your sources |
| **Add Component Project/Group** | Add a project or group, with an optional token for private access |
| **Update All Component Versions to Latest** | Bump every outdated semver pin in the active file |
| **Refresh Components Cache** | Refresh cached component data |
| **Update Cache** | Force a full re-fetch |
| **Reset Cache** | Clear all cached data |
| **Show Cache Status** | Show cache info and stats |

The debugging commands `gitlab-component-helper.debugCache`, `gitlab-component-helper.showPerformanceStats` and `gitlab-component-helper.testProviders` are hidden from the palette. They still run if you bind them to a key.

## Settings reference

Every setting is also editable from the Settings UI under **GitLab Component Helper**.

<details>
<summary><strong>All settings</strong></summary>
<br>

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `gitlabComponentHelper.componentSources` | array | _see [Configuration](#configuration)_ | GitLab repositories with reusable components. Each item takes `name`, `path`, `gitlabInstance`, and optionally a `discovery` block or a `tagPattern` (see the advanced guides). |
| `gitlabComponentHelper.additionalFileGlobs` | array | `[]` | Extra GitLab CI file globs, merged with the built-in defaults. Patterns match at any depth (e.g. `ci/*.yml` → `**/ci/*.yml`). |
| `gitlabComponentHelper.versionCheck.enabled` | boolean | `true` | Warn when a component pinned to a semantic version has a newer stable release. Checked on open/save. |
| `gitlabComponentHelper.versionCheck.severity` | string | `information` | Severity of the "newer version available" diagnostic. One of `warning`, `information`. |
| `gitlabComponentHelper.codeLens.enabled` | boolean | `true` | Show a code lens above each component include with its name, an update to the latest version, a details link, and a count of missing required inputs. |
| `gitlabComponentHelper.mcp.enabled` | boolean | `false` | Offer the bundled [MCP server](https://github.com/eFAILution/gitlab-component-helper/blob/main/docs/mcp.md) to Copilot Chat and other in-editor AI clients. When one starts it, it gets your workspace folders and the tokens for your user-level instances. Application scope only. |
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
| `gitlabComponentHelper.discovery.templateRoots` | array | `["templates"]` | Directories scanned for components (up to 5). See [discovery tuning](https://github.com/eFAILution/gitlab-component-helper/blob/main/docs/discovery.md). |
| `gitlabComponentHelper.discovery.maxDepth` | number | `1` | Subdirectory depth to recurse under each root. Range `0`–`3`. |
| `gitlabComponentHelper.discovery.filePatterns` | array | `["*.yml", "*.yaml"]` | Filename globs for template files (filename only, no path globs). |
| `gitlabComponentHelper.discovery.templateFileNames` | array | `["template.yml", "template.yaml"]` | Filenames recognised inside per-component subfolders. |
| `gitlabComponentHelper.gitlabToken` | string | `""` | **Deprecated.** Stores tokens in plain text. Use **GitLab Components: Add Component Project/Group** instead. |

</details>

## Troubleshooting

<details>
<summary><strong>No components showing up</strong></summary>
<br>

Check that the file's language mode is YAML and that at least one component source is configured.

</details>

<details>
<summary><strong>HTTP 401 or "token expired"</strong></summary>
<br>

The token is expired or invalid. Re-add it with **GitLab Components: Add Component Project/Group**, or use the **Update Token** action in the error view. Make sure it has the **`read_api`** scope and at least **Reporter** access.

</details>

<details>
<summary><strong>Version dropdown won't load</strong></summary>
<br>

Check that you can reach the GitLab instance, verify the token and its permissions, then run **GitLab Components: Refresh Components Cache**.

</details>

<details>
<summary><strong>Copilot doesn't see GitLab Component Helper</strong></summary>
<br>

- Turn on `gitlabComponentHelper.mcp.enabled` in your **user** settings. Workspace settings can't turn it on.
- Open a folder. The server isn't offered when no folder is open.
- Use **Agent** mode, and enable the server in the tools picker.
- Run **MCP: List Servers** to start, restart, or see the server's output.
- After you add or change a token, restart the server from **MCP: List Servers** if it doesn't pick the change up.
- "Host isn't allowed": add that instance to `gitlabComponentHelper.componentSources` in your **user** settings.

</details>

<details>
<summary><strong>Still stuck?</strong></summary>
<br>

Set `gitlabComponentHelper.logLevel` to `DEBUG`, reproduce the problem, and [open an issue](https://github.com/eFAILution/gitlab-component-helper/issues) with the output and your configuration (leave out any tokens).

</details>

## Contributing

Issues and pull requests are welcome.

```bash
git clone https://github.com/eFAILution/gitlab-component-helper.git
cd gitlab-component-helper
npm install
npm run compile
```

Press `F5` to launch an Extension Development Host with the extension loaded. You'll need VS Code 1.120.0+ and Node.js 22+.

- Start from an issue, one PR per issue. Branch from `beta` as `<type>/<issue>-<short-description>` (for example `fix/412-hover-crash`), open the PR against `beta`, and put `Closes #<issue>` on its first line. The full rules are in [AGENTS.md](https://github.com/eFAILution/gitlab-component-helper/blob/main/AGENTS.md#issues-branches-and-records).
- Use [conventional commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `chore:`, …).
- `npm test` runs the unit suite. `npm run test:extension-host` runs the tests inside real VS Code.
- Releases are cut by [release-it](https://github.com/release-it/release-it): on every push to `beta`, and on `main` when a maintainer runs the Release workflow. Publishing to the Marketplace is a manual step for both. See [docs/RELEASING.md](https://github.com/eFAILution/gitlab-component-helper/blob/main/docs/RELEASING.md).

A programmatic API for other extensions is planned but not exposed yet. [docs/api.md](https://github.com/eFAILution/gitlab-component-helper/blob/main/docs/api.md) describes the intended contract.

## License

[MIT](https://github.com/eFAILution/gitlab-component-helper/blob/main/LICENSE)

Script highlighting and linting are inspired by [YAML with Script](https://gitlab.com/matthiesen-technology/yaml-with-script) by Matthiesen Technology (MIT).

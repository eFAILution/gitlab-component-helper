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

[![AICaC](https://img.shields.io/badge/AICaC-Comprehensive-success.svg)](https://github.com/eFAILution/AICaC)


Pick inputs in the details panel and watch the YAML it will insert update as you go.

![The details panel previewing the YAML as inputs change](images/screenshots/details-preview.gif)

Hover a component for its inputs, an update link, and a way into the details panel.

![Hovering a component, with Update, Details and Open in GitLab actions](images/screenshots/hover.png)

Completion shows each component's version and project, and marks the latest version and the one already in the file.

![Completion offering components and versions](images/screenshots/completion.png)

A mistyped input gets a "Did you mean" and a one-click rename. The status bar counts components and updates.

![Diagnostics on a mistyped input, with a ranked rename](images/screenshots/diagnostics.png)

## Quick start

1. Install **GitLab Component Helper** from the Extensions view, or run `code --install-extension eFAILution.gitlab-component-helper`.
2. Open a `.gitlab-ci.yml` and type `component:`. Suggestions come with versions already filled in.
3. Hover any component URL to read its docs and inputs.
4. Run **GitLab Components: Browse Components** from the Command Palette to explore everything your sources offer.

Want your own components in the list? Run **GitLab Components: Add Component Project/Group** and point it at a project or group. A token is only needed for private ones.

Using Copilot Chat? Turn on `gitlabComponentHelper.mcp.enabled` and let the agent [fix your components](#let-copilot-fix-your-components-beta).

## Features

### Browse and insert

The Component Browser lists every component from your projects and groups, on any GitLab instance. Search, pick a version, and insert it, with its inputs filled in as placeholders if you want them.

The details panel shows a component's inputs and the exact YAML it will insert. **Raw YAML** shows the original template.

Component data is cached for an hour. Nothing is fetched until you use a GitLab CI file or run a command that needs components.

<details>
<summary><strong>Keyboard shortcuts in the browser</strong></summary>
<br>

| Key | What it does |
| --- | --- |
| `↑` `↓` | Move between rows |
| `→` `←` | Expand or collapse a source |
| `Home` `End` | Jump to the first or last row |
| `Enter` | Insert the focused component (or expand a source) |
| `Space` | Open the component's details |
| `V` | Choose a version for the focused component |

</details>

### Complete as you type

You get suggestions for component paths, versions, and input names. Variables such as `$CI_SERVER_FQDN` and `$CI_PROJECT_PATH` work in component URLs.

- After `@`, versions are listed newest first. The latest stable release and any version already in the file are marked.
- Picking a component also adds an `inputs:` block with its required inputs, when the include has none yet.

### Docs on hover

Hover a component to see its description, inputs, defaults, and whether a newer version exists. The links at the bottom update it or show its details. Ctrl+click (Cmd+click on macOS) goes to its template on GitLab.

### Inputs that check themselves

Inputs are checked as you type. Unknown names, missing required inputs and values an input doesn't accept (wrong type, not in `options`, no match for `regex`) get flagged, with Quick Fixes to add what's missing. A mistyped input name gets the closest matches as ranked rename suggestions, best first. A component path written with `https://` is flagged too, since GitLab rejects it, with a Quick Fix that removes the scheme.

- **Fix all** applies every clear-cut fix in the file at once: renames with a single obvious match, a `https://` dropped from a component path, and placeholders for missing required inputs. It never bumps versions. To run it on save, add this to your settings:

  ```json
  "editor.codeActionsOnSave": { "source.fixAll.gitlabComponents": "explicit" }
  ```

- The **status bar** counts the components in the file and how many have updates. Click it to update them all.
- A **code lens** above each include shows its name, updates, details, and how many required inputs are missing.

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

- Hover shows whether your version is up to date.
- An outdated pin gets a blue underline and an **Update to `X.Y.Z`** Quick Fix (`Ctrl+.` / `Cmd+.`).
- **GitLab Components: Update All Component Versions to Latest** updates every outdated pin in the file.

![Updating an outdated pin with a Quick Fix, then updating the rest](https://github.com/user-attachments/assets/85ecce79-7187-42b3-9b97-c88437026e1c)

Branches, `~latest`, partial versions (`1`, `1.2`), and commit SHAs are left alone, and pre-releases are never suggested. You can also [choose a default version for a component](https://github.com/eFAILution/gitlab-component-helper/blob/main/docs/settings.md#choose-a-default-version-for-a-component).

### Shell colours and ShellCheck

Job scripts are coloured as shell. With [ShellCheck](https://www.shellcheck.net/) installed, they are also checked as you edit, with Quick Fixes to silence a finding. The checks know how GitLab runs jobs, so a variable set in `before_script` counts in `script`.

See [job scripts](https://github.com/eFAILution/gitlab-component-helper/blob/main/docs/scripts.md) for how to install and tune it.

### Private components

Add a private project or group with **GitLab Components: Add Component Project/Group**. You enter a token once per GitLab instance, and it's reused for everything on that instance.

- Tokens live in VS Code **SecretStorage**: encrypted, never in plain text or settings files.
- They're only sent to the instance you added them for.
- Use the **`read_api`** scope, on a user with at least **Reporter** access to the project.

> **Heads up:** the old `gitlabComponentHelper.gitlabToken` setting stores tokens in plain text and is deprecated. Re-add the source with the command above, then clear that field.

### Let Copilot fix your components (beta)

The extension includes an MCP server, which lets AI agents check your components the way the editor does. In Copilot Chat, the agent can find wrong inputs and old versions, look up the inputs a component takes, and suggest components from your own sources.

It's off by default. To try it:

1. In your **user** settings, turn on `gitlabComponentHelper.mcp.enabled`.
2. Start Copilot Chat, switch to **Agent**, and check that **GitLab Component Helper** is enabled in the tools picker. VS Code may ask you to trust the server the first time.
3. Ask something like "Find and fix the GitLab CI component problems in this repo."

The server only reads. It suggests edits, and the agent applies them through your editor's normal approval. Your tokens only go to the GitLab instances in your user settings or saved tokens, and never appear in results or logs.

Claude Code, Cursor and other MCP clients can run it from npm: `npx -y gitlab-component-helper`. The [MCP server guide](https://github.com/eFAILution/gitlab-component-helper/blob/main/docs/mcp.md) covers setup, tools, and limits. The [npm package](https://www.npmjs.com/package/gitlab-component-helper) page shows how to add your own components and a token.

### Check CI files in your pipeline

The `gitlab-ci-check` command runs the same checks in a pipeline. It fails the job on errors and writes a GitLab Code Quality report for the merge request. The [CLI guide](https://www.npmjs.com/package/gitlab-ci-check) shows how to set it up.

## Configuration

Most people only need component sources. Add them with the command above, or in `settings.json`:

```jsonc
"gitlabComponentHelper.componentSources": [
  { "name": "OpenTofu Components", "path": "components/opentofu", "gitlabInstance": "gitlab.com" },
  { "name": "Internal CI Components", "path": "devops/ci-components", "gitlabInstance": "gitlab.company.com" },
  { "name": "Platform group", "path": "platform", "gitlabInstance": "gitlab.company.com", "type": "group" }
]
```

This list replaces the default one.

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

## Settings reference

The [settings page](https://github.com/eFAILution/gitlab-component-helper/blob/main/docs/settings.md) lists all of them. These are the ones people change most:

| Setting | Default | What it does |
| --- | --- | --- |
| `gitlabComponentHelper.componentSources` | GitLab's OpenTofu, SAST and secret detection components | Projects and groups to list components from |
| `gitlabComponentHelper.additionalFileGlobs` | `[]` | More files to treat as GitLab CI |
| `gitlabComponentHelper.versionCheck.enabled` | `true` | Tell you when a pinned component has a newer stable version |
| `gitlabComponentHelper.codeLens.enabled` | `true` | Show the line above each include |
| `gitlabComponentHelper.shellcheck.enabled` | `true` | Check job scripts when ShellCheck is installed |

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

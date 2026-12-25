# MCP server

GitLab Component Helper ships a [Model Context Protocol](https://modelcontextprotocol.io) server. Coding agents use it
to check the GitLab CI/CD components in your repository and to fix them: unknown or missing inputs, local includes that
point nowhere, and components with a newer stable version. Agents can also use it to find components for a new
pipeline.

The server reads your workspace and GitLab. It never edits files. It returns findings with `suggestedEdits`, and the
agent applies them through its own edit and approval flow.

## Tools

| Tool | What it does |
|---|---|
| `validate_ci_file` | Findings for a file, a directory, or every GitLab CI file in the workspace: unknown inputs, missing required inputs, values an input doesn't accept, missing local includes, unfetchable components, outdated versions. Pick checks with `checks: ["inputs", "versions", "local-includes"]`. |
| `get_component_spec` | The inputs a component version declares: name, type, required, default, options, description. Also the available versions and the latest stable one. |
| `check_component_versions` | Only the outdated-version findings, each with an edit that bumps the pinned version. |
| `list_component_usages` | Every component and local include, with its line, version, and the input names passed. |
| `list_component_versions` | Tags, branches, and the latest stable version of a component. |
| `search_components` | Word search over the components in your `componentSources`: name, path, latest stable version, a one-line description, and input names. Paged. Marks the ones your CI files already include. |
| `draft_component_include` | The `include:` entry for a component, pinned to the exact latest stable version (looked up when you call it), with required inputs filled in or marked `TODO: set value`. A default over 2000 characters is not copied: that input gets the placeholder and a note in `warnings`. Text only: the agent adds it to the file. |

### Prompts

The server offers one MCP prompt, `setup_ci`. Its arguments `goal` and `file` are both optional. `goal` says what the
pipeline should do. `file` is the CI file to draft into, `.gitlab-ci.yml` by default.

In VS Code chat, type `/` and pick it from the GitLab Component Helper server. It shows as `/mcp.<server>.setup_ci`.
The prompt tells the agent to read the repository, search for components, read their specs, draft the entries, ask
you, and then validate the file.

## Use it in VS Code with GitHub Copilot

The extension registers the server with VS Code, so there is nothing to install. It is off by default.

1. Install or update GitLab Component Helper (the latest beta).
2. In your **user** settings, turn on `gitlabComponentHelper.mcp.enabled`.
3. Open the Chat view and switch to **Agent** mode.
4. Open the tools picker (the tools icon in the chat input) and make sure **GitLab Component Helper** is enabled.
5. The first time an agent uses the server, VS Code may ask you to trust or start it. Allow it. You can also start,
   stop, and inspect it with the **MCP: List Servers** command.

When an in-editor AI client starts the server, it gets:

- your workspace folders as its roots (with no folder open, no server is offered)
- your `gitlabComponentHelper.*` settings. Network, cache, and logging settings come from your user settings only;
  a workspace's `.vscode/settings.json` can only change catalog and checking settings
- the tokens you saved with **GitLab Components: Add Component Project/Group**, for the instances in your token list and in your
  **user** `componentSources` setting (never instances named only by workspace or folder settings)
- a copy of the extension's component cache, so it can answer specs the editor already has without fetching them

When VS Code starts the server, the extension writes the tokens to a one-time file in its private storage folder
(readable only by you) and passes the server just the file's path. The server reads the file and deletes it as it
starts, and the extension deletes it after 30 seconds if the server never did. Tokens never sit in the server's
environment, settings, or logs, so a terminal command can't read them from the running process. (If you start VS
Code from a shell that exports `GITLAB_TOKEN` or `GCH_TOKEN_*`, those pass through to the server like any child
process, so don't.) The server is off by default:
turn on `gitlabComponentHelper.mcp.enabled` in your user settings to offer it. It is an application setting, so a
workspace can't turn it on or off. After you add or change a token, VS Code restarts the server so it picks the change
up.

### Prompts to try

- "Find and fix the GitLab CI component problems in this repo."
- "Validate `.gitlab-ci.yml` and fix any unknown or missing component inputs."
- "Which components in this repo are out of date? Upgrade them, and check each new version's inputs before you change
  anything."
- "What inputs does `gitlab.com/components/opentofu/full-pipeline@2.0.0` take?"
- "Set up CI for this repo with our components. Show me the include block before you write it."

## Use it with other MCP clients

The npm package `gitlab-component-helper` runs the same server the extension gives Copilot. It needs Node.js 22 or later.

Claude Code:

```sh
claude mcp add -s user gitlab-component-helper -- npx -y gitlab-component-helper
```

Cursor and other clients that read an `mcpServers` block:

```json
{
  "mcpServers": {
    "gitlab-component-helper": {
      "command": "npx",
      "args": ["-y", "gitlab-component-helper"],
      "env": { "GCH_TOKEN_GITLAB_COM": "<personal access token with read_api>" }
    }
  }
}
```

Tokens come from `GCH_TOKEN_<HOST>` or `GITLAB_TOKEN` in the environment; tokens saved in VS Code are not shared. The root is the folder the client starts the server in. Add `"--root", "<dir>"` to `args` to use another folder.

To run the bundle from an installed extension instead, use `node` and the path to `out/mcp/server.js` inside the extension folder, for example `~/.vscode/extensions/efailution.gitlab-component-helper-<version>/out/mcp/server.js`.

### Options

| Option | Meaning |
|---|---|
| `--root <dir>` | A workspace root the tools may read. Repeat it for several. Default: the working directory. |
| `--cache-dir <dir>` | Where to keep the component cache. Default: `GCH_CACHE_DIR`, else `$XDG_CACHE_HOME` or `~/.cache`, then `gitlab-component-helper/mcp`. |
| `--log-level <level>` | `DEBUG`, `INFO`, `WARN`, or `ERROR`. Logs go to stderr. Default: `GCH_LOG_LEVEL`, else the `logLevel` setting. |
| `--config <json>` | Settings as JSON, for example `'{"componentSources":[...]}'`. |

### Settings

Settings are read in this order, and the first that sets a key wins:

1. `--config`
2. `GCH_CONFIG_JSON`
3. `GCH_LOG_LEVEL` (for `logLevel`)
4. `<first root>/.gitlab-component-helper.json`, keys without the `gitlabComponentHelper.` prefix
5. `<first root>/.vscode/settings.json`, the `gitlabComponentHelper.*` keys
6. The extension's defaults

The keys are the same as the [extension settings](../README.md#settings-reference). `gitlabToken` is refused
everywhere: pass tokens through the environment.

The two files inside the repository (4 and 5) may only set catalog and checking behavior: `componentSources`,
`discovery.*`, `additionalFileGlobs`, `versionCheck.*`, and `versionPreferences`. Network, cache, and logging settings
(`httpTimeout`, `retryAttempts`, `batchSize`, `cacheTime`, `logLevel`) from those files are ignored with a warning. A
`componentSources` host that only those files name is listed but never contacted (see below).

### Tokens

- `GCH_TOKENS_HANDOFF`: path to a one-time file holding the same JSON as `GCH_TOKENS_JSON`. The server reads it and
  **deletes it**, and refuses it if it is a symlink, larger than 64 KB, or (on macOS and Linux) readable by other users
  or owned by someone else. This is what the extension passes.
- `GCH_TOKENS_JSON`: a JSON object of exact host (with `:port` if not 443) to token, for example
  `{"gitlab.example.com": "glpat-..."}`. Each token is used only for exactly its host.
- `GCH_TOKEN_<HOST>`: a token for one instance. The host is upper-cased, with `.`, `-`, and `:` turned into `_`, so
  `GCH_TOKEN_GITLAB_COM` is gitlab.com and `GCH_TOKEN_GITLAB_EXAMPLE_COM` is gitlab.example.com. That name could also
  belong to `gitlab-example.com`, so such a token is only used for gitlab.com or a host you name in `GCH_TOKEN_HOSTS`
  (comma-separated) or in `--config` `componentSources`. A host named by `GCH_CONFIG_JSON` or a repository file never
  gets one, and if two named hosts share a variable name, neither does.
- `GITLAB_TOKEN`: used for the host in `GITLAB_HOST`, which defaults to gitlab.com.

For terminal setups, prefer `GCH_TOKENS_JSON`: it binds each token to exactly one host, with nothing left to guess.

Tokens are trimmed, so a trailing newline from pasting is fine. A token with control characters in it is ignored with
a warning that names the variable, not the token. The server reads all token variables once and removes them from its
environment, so the `git` processes it starts never see them.

Anyone who can read your process environment as the same OS user (for example with `ps eww`) can read tokens passed
in variables, even after the server removes them. That is the same exposure as any CLI tool that takes a token from
the environment. The in-editor setup avoids it with the hand-off file.

### Which hosts the server contacts

Only HTTPS, and only to hosts the launcher trusts:

- gitlab.com
- hosts you gave a token for
- the `componentSources` hosts from `--config`
- hosts in `GCH_TRUSTED_HOSTS` (comma-separated). The extension fills it from your **user** `componentSources`.

Hosts are matched with their port, so `gitlab.example.com:8443` must be listed as such. A host named only by the
repository's `.gitlab-component-helper.json` or `.vscode/settings.json` (or by `GCH_CONFIG_JSON`) is never contacted: a
cloned repository must not choose where the server sends requests. A component on such a host is reported in
`blockedHosts` with how to allow it: add it to your user settings, not to the repository. `search_components` works
the same way: a `componentSources` entry on a host the server may not contact is not searched, and the host is listed
in `catalog.blockedHosts`.

Self-managed GitLab on an internal network works. Link-local addresses (like the 169.254.169.254 cloud metadata
endpoint), other known metadata endpoints, unspecified, and multicast addresses are always refused, also when written
as IPv6 that carries an IPv4 address. Plain `http://` instances aren't supported.

### Caching

The server caches the specs it fetches in its cache directory, so asking about the same component again doesn't go
back to GitLab. A spec pinned to a version tag (`1.2.0`) is reused for as long as it's cached. A spec pinned to
anything else (a branch, `~latest`, a partial version like `1.2`) can change, so it's fetched again after
`cacheTime` (an hour by default). Failed lookups are never cached.

The first `search_components` call lists every allowed source and stores the result in the cache directory under
`mcp-catalog`. Later calls, also after a restart, reuse it for `cacheTime`. It is listed again when `cacheTime` has
passed, when `componentSources` changed, or when the agent passes `refresh: true` (at most once a minute). A listing
where a source failed, or a group could be read only in part (some of its projects hit a rate limit or a timeout), is
not written to the cache directory. It is reused in memory for at most five minutes, and a
restart lists again. When a source fails on a later listing, the entries the earlier listing held for that source
are kept (from memory, or from the stored copy) and the failure is still reported. For a partly read group, the
components that were read are listed and `catalog.sourceErrors` says how many projects could not be read. Specs still go through the spec cache above, so the catalog adds no second spec cache.

When VS Code starts the server, the extension also writes the specs from its own cache to
`mcp-seed/components.json` in its storage folder (readable only by you) and passes the path in `GCH_CACHE_SEED`. The
server uses those specs when its own cache has nothing fresh. The file holds component specs only, no tokens. While
the server is on, the extension rewrites the file a couple of seconds after its cache changes, and a running server
picks up the new copy within a second. Resetting the extension's cache also clears what the server fetched. Other
clients can point `GCH_CACHE_SEED` at a file in the same format, or leave it unset.

### Limits

- Each response body is capped at 10 MB.
- Each request must finish within three `httpTimeout` periods. `httpTimeout` is clamped to 1-60 s and `retryAttempts`
  to 0-5. Refused requests are never retried.
- Each tool call stops after 60 s, and at most 4 run at once.
- A search returns at most 50 results per page. A query has at most 10 words and 200 characters.
- The first listing of the sources can take a while. If it takes longer than 45 s, the tool answers that the catalog is
  still being listed. The listing finishes in the background, so ask again.
- The catalog holds at most 5000 components.
- A file walk covers at most 500 CI files and 5000 directories. It skips `node_modules`, `.git`, `.venv`, `venv`,
  `target`, `dist`, `build`, `out`, `.next`, `vendor`, `.terraform`, and `coverage`.

### Which files the server reads

Only regular files of up to 1 MB under the roots. A path must be inside a root as written and after resolving
symlinks. Symlinks are checked one at a time before anything resolves them: a link must be relative and stay inside
the roots, so a link to an absolute path (for example a network mount) is refused. Paths with `..`, UNC and `\\?\`
paths, symlinks that lead outside a root, and missing files all get the same
"not found under the workspace roots" answer. FIFOs and devices are never opened. The repository's config files are
read through the same checks.

### Edits

Findings and `check_component_versions` results carry `suggestedEdits`. In `range` and `suggestedEdits`, `line` is
0-based and `startCol`/`endCol` are 0-based UTF-16 offsets. Replace that range with `newText`.

## Protocol

Newline-delimited JSON-RPC 2.0 over stdio. The server negotiates MCP revisions 2025-11-25, 2025-06-18, 2025-03-26, and
2024-11-05. `prompts/list` and `prompts/get` work on every revision. `title` is sent on 2025-06-18 and later.
`structuredContent` and `outputSchema` are sent on 2025-06-18 and later. Every tool result also has a text
block. The stateless 2026-07-28 revision isn't implemented: a client that probes with `server/discover` gets "method
not found" and falls back to `initialize`. Invalid tool arguments come back as an `isError` tool result. A request
cancelled with `notifications/cancelled` gets no response.

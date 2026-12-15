# gitlab-component-helper

An [MCP](https://modelcontextprotocol.io) server for GitLab CI/CD components, built for teams that keep their own components on a private or self-hosted GitLab. It is the same server the [GitLab Component Helper](https://marketplace.visualstudio.com/items?itemName=eFAILution.gitlab-component-helper) VS Code extension gives Copilot, packaged for every other MCP client. It needs Node.js 22 or later and has no dependencies.

```sh
npx -y gitlab-component-helper
```

With it, an agent can check the components a CI file already uses (unknown or missing inputs, outdated versions, missing local includes) and set up CI from your own components: search them, read their inputs, and draft `include:` entries pinned to the latest stable version. The server only reads. The agent makes the edits.

## Set it up

Claude Code:

```sh
claude mcp add -s user gitlab-component-helper \
  -e GCH_TOKEN_GITLAB_EXAMPLE_COM=<token> \
  -- npx -y gitlab-component-helper \
  --config '{"componentSources":[{"name":"Platform components","path":"platform/ci-components","gitlabInstance":"gitlab.example.com"}]}'
```

Cursor (`.cursor/mcp.json`) and any other client that reads an `mcpServers` block:

```json
{
  "mcpServers": {
    "gitlab-component-helper": {
      "command": "npx",
      "args": [
        "-y",
        "gitlab-component-helper",
        "--config",
        "{\"componentSources\":[{\"name\":\"Platform components\",\"path\":\"platform/ci-components\",\"gitlabInstance\":\"gitlab.example.com\"}]}"
      ],
      "env": { "GCH_TOKEN_GITLAB_EXAMPLE_COM": "<token>" }
    }
  }
}
```

Replace `gitlab.example.com` and `platform/ci-components` with your GitLab host and the project that holds your components. Add one entry per component project.

## Your component library

Run with npx, the server can't see your VS Code settings, so tell it where your components live. It reads `componentSources` from, highest first:

1. `--config '<json>'` in the server's arguments. Hosts named here are trusted.
2. `GCH_CONFIG_JSON` in the server's environment.
3. `.gitlab-component-helper.json` in the project folder, committed so the whole team shares one list:

   ```json
   {
     "componentSources": [
       { "name": "Platform components", "path": "platform/ci-components", "gitlabInstance": "gitlab.example.com" }
     ]
   }
   ```

A host named only by `GCH_CONFIG_JSON` or a repository file is never contacted, so a cloned repo can't point the server at a host you didn't choose. To use one, name it yourself in the server's environment: `GCH_TOKEN_HOSTS=gitlab.example.com` (comma-separated) with its token, or `GCH_TRUSTED_HOSTS=gitlab.example.com` for a host that needs no token. gitlab.com is always trusted.

## Tokens

Private components need a token with `read_api`. Set `GCH_TOKEN_<HOST>` in the server's environment, with the host in upper case and `.`, `-` and `:` as underscores: `GCH_TOKEN_GITLAB_EXAMPLE_COM` for `gitlab.example.com`. Since that name could also mean another host, the token is only used for gitlab.com and for hosts named in `--config` or `GCH_TOKEN_HOSTS`. For exact hosts, use `GCH_TOKENS_JSON='{"gitlab.example.com":"<token>"}'` instead. `GITLAB_TOKEN` works for gitlab.com. Tokens saved in VS Code are not shared.

## Options

The server works on the folder the client starts it in. Pass `--root <dir>` to use another one. `--cache-dir` and `--log-level` are also available.

See [docs/mcp.md](https://github.com/eFAILution/gitlab-component-helper/blob/main/docs/mcp.md) for the tools, prompts and every setting. To check CI files in a pipeline, use [`gitlab-ci-check`](https://www.npmjs.com/package/gitlab-ci-check).

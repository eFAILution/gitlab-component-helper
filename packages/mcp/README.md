# gitlab-component-helper

An [MCP](https://modelcontextprotocol.io) server for GitLab CI/CD components. It is the same server the [GitLab Component Helper](https://marketplace.visualstudio.com/items?itemName=eFAILution.gitlab-component-helper) VS Code extension gives Copilot, packaged for every other MCP client. It needs Node.js 22 or later and has no dependencies.

```sh
npx -y gitlab-component-helper
```

## Set it up

Claude Code:

```sh
claude mcp add -s user gitlab-component-helper -- npx -y gitlab-component-helper
```

Cursor (`.cursor/mcp.json`) and any other client that reads an `mcpServers` block:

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

## Tokens

Private components need a token with `read_api`. Set `GCH_TOKEN_<HOST>` (the host in upper case, dots as underscores, such as `GCH_TOKEN_GITLAB_COM`) or `GITLAB_TOKEN` in the server's environment. Tokens saved in VS Code are not shared.

The server works on the folder the client starts it in. Pass `--root <dir>` to use another one.

See [docs/mcp.md](https://github.com/eFAILution/gitlab-component-helper/blob/main/docs/mcp.md) for the tools, options and settings. To check CI files in a pipeline instead, use [`gitlab-ci-check`](https://www.npmjs.com/package/gitlab-ci-check).

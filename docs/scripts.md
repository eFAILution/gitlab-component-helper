# Job scripts

## Shell colours

Job `before_script`, `script` and `after_script` blocks are coloured as shell, the way they would be in a `.sh` file, while the rest of the file keeps its YAML colours.

- Only job-level keys count, so a component input or a global variable named `script` stays YAML. So do `!reference` tags, aliases, and the `- ` and `|` markers.
- It works with VS Code's YAML grammar and with Red Hat's.
- Grammars can't see file names, so `script:` keys in other YAML files are coloured too.
- If [YAML with Script](https://marketplace.visualstudio.com/items?itemName=matthiesen-technology.yaml-with-script) is installed, its colouring wins. Disable it to use this one.

## ShellCheck

Install [ShellCheck](https://www.shellcheck.net/) (`brew install shellcheck`, `apt install shellcheck` or `winget install koalaman.shellcheck`) and job scripts are checked as you edit, in folders you [trust](https://code.visualstudio.com/docs/editing/workspaces/workspace-trust). Findings appear in the Problems panel, each linked to its wiki page. Without ShellCheck you get one message, and linting is skipped.

The checks follow how GitLab runs jobs, so you don't get noise:

- Only job-level script keys are checked, not a component input named `script`.
- A job's `before_script` and `script` run in one shell, so variables set in `before_script` count. That's its own `before_script`, or one inherited through `extends`, from `default:` or the global one.
- Variables from `variables:`, `rules: variables:` and `parallel: matrix:` aren't reported as unassigned. List project or group CI/CD variables in `gitlabComponentHelper.shellcheck.knownVariables`.
- Comparing or testing an input, as in `if [ "$[[ inputs.mode ]]" == "fast" ]`, isn't reported, since GitLab fills the value in per pipeline.
- `!reference` tags and aliases are checked where they're defined.

To silence a finding, use the Quick Fix (`Ctrl+.` / `Cmd+.`). **Disable SC#### for this command** adds a `# shellcheck disable=` line above it, inside `|` blocks. **Ignore SC#### in workspace settings** adds the code to `gitlabComponentHelper.shellcheck.exclude`. Set `gitlabComponentHelper.shellcheck.shell` to match your job images (default `bash`).

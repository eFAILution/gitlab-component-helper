# gitlab-ci-check

Check GitLab CI files in a pipeline, with the checks from the [GitLab Component Helper](https://github.com/eFAILution/gitlab-component-helper) VS Code extension:

- unknown and missing component inputs
- `local:` includes that don't exist
- components with a newer stable version
- ShellCheck findings in job scripts

The [CLI guide](https://github.com/eFAILution/gitlab-component-helper/blob/main/docs/cli.md#run-it-in-gitlab-ci) has a GitLab CI/CD component that runs it with pinned versions and caching. Save it in a component project, then include it:

```yaml
include:
  - component: $CI_SERVER_FQDN/my-group/ci-components/gitlab-ci-check@1.0.0
    inputs:
      fail-on: warning
```

Add a token with `read_api` as a masked CI/CD variable named `GITLAB_TOKEN`.

See the [full guide](https://github.com/eFAILution/gitlab-component-helper/blob/main/docs/cli.md) for options, file selection and exit codes.

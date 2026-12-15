import { Icon } from '../../views/icons';

const EXAMPLE_CONFIG = `[
  {
    "name": "GitLab CI Examples",
    "path": "gitlab-org/gitlab-foss",
    "gitlabInstance": "gitlab.com"
  },
  {
    "name": "Internal Components",
    "path": "your-group/your-project",
    "gitlabInstance": "gitlab.your-company.com"
  }
]`;

/** The initial and between-data state, before the first `setData` arrives. */
export function LoadingState() {
  return (
    <div class="state state-loading" role="status">
      <span class="spinner spinner-large" />
      <p>Loading GitLab CI/CD components...</p>
    </div>
  );
}

/** Guidance shown when no component sources are configured. */
export function NoSourcesState({ onOpenSettings }: { onOpenSettings: () => void }) {
  return (
    <div class="state">
      <h2>Configure component sources</h2>
      <p>No GitLab component sources are configured. Add sources in your settings.</p>
      <p>Go to Settings, then Extensions, GitLab Component Helper, Component Sources. Example:</p>
      <pre class="state-example">{EXAMPLE_CONFIG}</pre>
      <button type="button" class="button" onClick={onOpenSettings}>Open Settings</button>
    </div>
  );
}

/** Shown when loading the browser threw, as opposed to one source failing. */
export function FatalState(props: {
  message: string;
  authSummary?: string;
  onUpdateToken: () => void;
  onRetry: () => void;
  onOpenSettings: () => void;
}) {
  const { message, authSummary } = props;
  return (
    <div class="state">
      <div class="inline-error" role="alert">
        <Icon name="error" />
        <span>{authSummary ?? message}</span>
      </div>
      {authSummary && <pre class="failure-raw">{message}</pre>}
      <div class="state-actions">
        {authSummary && <button type="button" class="button" onClick={props.onUpdateToken}>Update Token</button>}
        <button type="button" class="button button-secondary" onClick={props.onRetry}>Try Again</button>
        <button type="button" class="button button-secondary" onClick={props.onOpenSettings}>Open Settings</button>
      </div>
    </div>
  );
}

/** Nothing matched the search. */
export function NoMatchesState({ query, onClear }: { query: string; onClear: () => void }) {
  return (
    <div class="state state-compact" role="status">
      <p>No components match "{query}".</p>
      <button type="button" class="link-button" onClick={onClear}>Clear search</button>
    </div>
  );
}

/** Sources are configured but none returned a component. */
export function EmptyState({ onRefresh }: { onRefresh: () => void }) {
  return (
    <div class="state state-compact">
      <p>No components found. Refresh to load components from your configured sources.</p>
      <button type="button" class="button" onClick={onRefresh}>Refresh</button>
    </div>
  );
}

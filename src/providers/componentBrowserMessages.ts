/**
 * What the extension host and the Component Browser webview send each other.
 *
 * `vscode`-free: the webview bundle imports these types, and the unit suite drives {@link toBrowserSources} directly.
 */

import type { SourceGroup } from './componentBrowserTypes';

/** One component as the tree shows it. Details, inputs and raw YAML stay on the host until a panel asks for them. */
export interface BrowserComponent {
  name: string;
  description: string;
  sourcePath: string;
  gitlabInstance: string;
  defaultVersion: string;
  availableVersions: string[];
  /** The source's tag template; its presence marks a monorepo and drives prefix-stripped version labels. */
  tagPattern?: string;
}

export interface BrowserProject {
  name: string;
  path: string;
  gitlabInstance: string;
  isExpanded: boolean;
  components: BrowserComponent[];
}

export interface BrowserSource {
  source: string;
  isExpanded: boolean;
  projects: BrowserProject[];
}

/**
 * A source that failed to load, or loaded only in part, with the host's plain-language read of why. `partial` is set
 * when the browser still has components for the source, which may be incomplete or out of date.
 */
export interface FailedSource {
  source: string;
  summary: string;
  raw: string;
  isAuth: boolean;
  partial?: true;
}

/** What the browser should show. Sent whole each time, so the client patches its tree rather than reloading it. */
export type BrowserPayload =
  | { kind: 'ready'; sources: BrowserSource[]; failures: FailedSource[] }
  | { kind: 'noSources' }
  | { kind: 'fatal'; message: string; authSummary?: string };

/** Messages the host posts to the browser webview. */
export type BrowserHostMessage =
  | { command: 'setData'; payload: BrowserPayload }
  | { command: 'showLoading'; message: string }
  | { command: 'showError'; message: string }
  | {
    command: 'versionsLoaded';
    /** Echo of the `fetchVersions` request's generation, so the page can drop answers from before a reset. */
    generation?: number;
    componentName: string;
    sourcePath: string;
    gitlabInstance: string;
    versions: string[];
    defaultVersion: string;
  }
  | { command: 'versionsError'; generation?: number; componentName: string; sourcePath: string; gitlabInstance: string; error: string };

/**
 * Trim the host's grouped tree to what the browser draws.
 *
 * @param groups Sources with their projects and components, as built for display.
 * @returns      The same shape without per-version details, parameters or raw YAML.
 */
export function toBrowserSources(groups: readonly SourceGroup[]): BrowserSource[] {
  return groups.map(group => ({
    source: group.source,
    isExpanded: group.isExpanded,
    projects: (Array.isArray(group.projects) ? group.projects : []).map(project => ({
      name: project.name,
      path: project.path,
      gitlabInstance: project.gitlabInstance,
      isExpanded: project.isExpanded,
      components: (Array.isArray(project.components) ? project.components : []).map(component => ({
        name: component.name,
        description: component.description || '',
        sourcePath: component.sourcePath,
        gitlabInstance: component.gitlabInstance,
        defaultVersion: component.defaultVersion,
        availableVersions: component.availableVersions ?? [],
        ...(component.tagPattern ? { tagPattern: component.tagPattern } : {}),
      })),
    })),
  }));
}

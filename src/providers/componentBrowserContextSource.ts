import { getComponentService } from '../services/component';
import type { GitLabCatalogComponent, GitLabCatalogVariable } from '../types/gitlab-catalog';
import type { ComponentGroup, SourceGroup } from './componentBrowserTypes';

/**
 * Fetch the project a hover or include line pointed the browser at, when it is not one of the configured sources, and
 * shape it as an expanded source group to show first.
 *
 * @param gitlabInstance The GitLab host of the project.
 * @param projectPath    The project's path.
 * @returns              The group, or null when the project has no components.
 * @throws               When the catalog fetch fails; the caller decides whether that matters.
 */
export async function fetchContextSource(gitlabInstance: string, projectPath: string): Promise<SourceGroup | null> {
  const catalog = await getComponentService().fetchCatalogData(gitlabInstance, projectPath, true);
  if (!catalog?.components || catalog.components.length === 0) {
    return null;
  }

  const sourceName = `Components from ${projectPath}`;
  const components = catalog.components.map((c: GitLabCatalogComponent): ComponentGroup => {
    const parameters = (c.variables || []).map((v: GitLabCatalogVariable) => ({
      name: v.name,
      description: v.description || `Parameter: ${v.name}`,
      required: v.required || false,
      type: v.type || 'string',
      default: v.default,
    }));
    const version = c.latest_version || 'latest';
    const documentationUrl = c.documentation_url ?? '';
    return {
      name: c.name,
      description: c.description || '',
      summary: c.summary,
      usage: c.usage,
      notes: c.notes,
      rawYaml: c.rawYaml,
      parameters,
      source: sourceName,
      sourcePath: projectPath,
      gitlabInstance,
      documentationUrl,
      versions: [{
        version, description: c.description || '', parameters, documentationUrl,
        source: sourceName, sourcePath: projectPath, gitlabInstance,
      }],
      versionCount: 1,
      defaultVersion: version,
      availableVersions: [version],
    };
  });

  return {
    source: sourceName,
    type: 'source',
    isExpanded: true,
    totalComponents: components.length,
    totalVersions: components.length,
    projectCount: 1,
    componentCount: components.length,
    projects: [{
      name: projectPath.split('/').pop() || projectPath,
      path: projectPath,
      gitlabInstance,
      type: 'project',
      isExpanded: true,
      components,
    }],
  };
}

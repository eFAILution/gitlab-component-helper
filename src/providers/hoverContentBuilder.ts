/**
 * Pure markdown builder for the component-hover card. Given a resolved `Component` plus the hovered document
 * location, returns the markdown body the provider feeds into `vscode.MarkdownString`.
 *
 * Layout: a signature line (name, pinned version, update hint), the description and input list, then an action row
 * of command links. Icons are codicons (`supportThemeIcons`), never emoji.
 */

import type { Component } from './componentDetector';
import { templateFileUrlForResolved } from '../utils/templateFileUrl';
import { isCleanSemver, isOutdated } from '../utils/semver';
import { buildComponentDocsMarkdown } from './componentDocsMarkdown';

export const DETACH_HOVER_COMMAND = 'gitlab-component-helper.detachHover';
export const UPDATE_COMPONENT_VERSION_COMMAND = 'gitlab-component-helper.updateComponentVersion';

/**
 * Trust for hover markdown. The body embeds component and input descriptions from remote specs, so a blanket
 * `isTrusted = true` would let a `[x](command:...)` link in a description run any command. Only our own commands
 * are enabled.
 */
export const HOVER_TRUSTED_COMMANDS: { readonly enabledCommands: readonly string[] } = Object.freeze({
  enabledCommands: Object.freeze([DETACH_HOVER_COMMAND, UPDATE_COMPONENT_VERSION_COMMAND]),
});

/** Where the hovered `component:` line lives, so a command can find the component again. */
export interface HoverContext {
  documentUri: string;
  position: { line: number; character: number };
}

/**
 * Build a `command:` URI whose arguments are percent-encoded. Beyond `encodeURIComponent`, `!'()*` are escaped as
 * well: markdown link syntax ends at the first literal `)`, so an unescaped one would cut the link short.
 */
export function buildCommandUri(command: string, args: readonly unknown[]): string {
  const encoded = encodeURIComponent(JSON.stringify(args)).replace(
    /[!'()*]/g,
    (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase(),
  );
  return `command:${command}?${encoded}`;
}

function isUpdateAvailable(component: Component, latestVersion: string | undefined): latestVersion is string {
  return Boolean(
    latestVersion &&
      component.version &&
      isCleanSemver(component.version) &&
      isOutdated(component.version, latestVersion),
  );
}

function buildSignatureLine(component: Component, updateTo: string | undefined): string {
  const version = component.version ? ` \`${component.version}\`` : '';
  const hint = updateTo ? ` &nbsp; $(arrow-up) ${updateTo} available` : '';
  return `$(package) **${component.name}**${version}${hint}`;
}

/** URL of the component's template file (or its project) on GitLab, when the component's origin is known. */
export function gitlabUrlForComponent(component: Component): string | undefined {
  if (!component.context) return undefined;
  const { gitlabInstance, path } = component.context;
  if (!component.templatePath) return `https://${gitlabInstance}/${path}`;
  return templateFileUrlForResolved({
    gitlabInstance,
    projectPath: path,
    version: component.version,
    templatePath: component.templatePath,
  });
}

function buildActionRow(
  component: Component,
  context: HoverContext,
  updateTo: string | undefined,
): string {
  const target = [context.documentUri, context.position.line];
  const actions: string[] = [];
  if (updateTo) {
    const updateUri = buildCommandUri(UPDATE_COMPONENT_VERSION_COMMAND, [...target, updateTo]);
    actions.push(`[$(arrow-up) Update to ${updateTo}](${updateUri})`);
  }
  actions.push(`[$(open-preview) Details](${buildCommandUri(DETACH_HOVER_COMMAND, target)})`);
  const gitlabUrl = gitlabUrlForComponent(component);
  if (gitlabUrl) {
    actions.push(`[$(link-external) Open in GitLab](${gitlabUrl})`);
  }
  return actions.join(' &nbsp;·&nbsp; ');
}

/**
 * Build the markdown body for a component-hover card.
 *
 * @param component     The resolved component to render.
 * @param context       Document + line of the hovered include, round-tripped through the action commands.
 * @param latestVersion The latest stable semver known for the component, when cached. An update is offered only
 *                      when `component.version` is a clean semver behind it.
 */
export function buildComponentHoverMarkdown(
  component: Component,
  context: HoverContext,
  latestVersion?: string,
): string {
  const updateTo = isUpdateAvailable(component, latestVersion) ? latestVersion : undefined;
  return [
    buildSignatureLine(component, updateTo),
    buildComponentDocsMarkdown(component),
    buildActionRow(component, context, updateTo),
  ]
    .filter(Boolean)
    .join('\n\n');
}

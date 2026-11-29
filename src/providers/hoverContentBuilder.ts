/**
 * Pure markdown builder for the component-hover card. Given a resolved `Component` plus the hovered document
 * location, returns the markdown body the provider feeds into `vscode.MarkdownString`.
 *
 * Layout: a signature line (name, pinned version, update hint), the description and input list, then an action row
 * of command links. Icons are codicons (`supportThemeIcons`), never emoji.
 */

import type { Component } from './componentDetector';
import type { ComponentParameter } from '../types/git-component';
import { templateFileUrlForResolved } from '../utils/templateFileUrl';
import { isCleanSemver, isOutdated } from '../utils/semver';
import { buildComponentDocsMarkdown } from './componentDocsMarkdown';
import { neutralizeCommandLinks } from '../utils/markdownSanitize';

export const DETACH_HOVER_COMMAND = 'gitlab-component-helper.detachHover';
export const UPDATE_COMPONENT_VERSION_COMMAND = 'gitlab-component-helper.updateComponentVersion';

/**
 * Trust for the hover's action row. Only this part is rendered trusted, and it holds nothing from remote specs: the
 * signature, description and inputs go in a separate untrusted `MarkdownString`. Only our own commands are enabled.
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
  const version = component.version ? ` \`${neutralizeCommandLinks(component.version).replace(/`/g, "'")}\`` : '';
  const hint = updateTo ? ` &nbsp; $(arrow-up) ${updateTo} available` : '';
  return `$(package) **${neutralizeCommandLinks(component.name)}**${version}${hint}`;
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

const LINK_BREAKING_CHARS = /[()[\]<>\s]/g;

/**
 * An https URL made safe to sit inside a markdown link in the trusted action row. The host and path come from the
 * include in the file, so a `)` in them could otherwise end the link and start a `command:` link of our own.
 */
function safeExternalLink(url: string | undefined): string | undefined {
  if (!url || !/^https:\/\/[A-Za-z0-9.-]+(:\d+)?\//.test(url)) return undefined;
  return url.replace(LINK_BREAKING_CHARS, char => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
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
  const gitlabUrl = safeExternalLink(gitlabUrlForComponent(component));
  if (gitlabUrl) {
    actions.push(`[$(link-external) Open in GitLab](${gitlabUrl})`);
  }
  return actions.join(' &nbsp;·&nbsp; ');
}

/** The hover card as two markdown bodies: `details` is remote-derived (render untrusted), `actions` is ours (trusted). */
export interface HoverMarkdownParts {
  details: string;
  actions: string;
}

/**
 * Build the markdown for a component-hover card, split by trust.
 *
 * @param component     The resolved component to render.
 * @param context       Document + line of the hovered include, round-tripped through the action commands.
 * @param latestVersion The latest stable semver known for the component, when cached. An update is offered only
 *                      when `component.version` is a clean semver behind it.
 */
export function buildComponentHoverParts(
  component: Component,
  context: HoverContext,
  latestVersion?: string,
): HoverMarkdownParts {
  const updateTo = isUpdateAvailable(component, latestVersion) ? latestVersion : undefined;
  return {
    details: [buildSignatureLine(component, updateTo), buildComponentDocsMarkdown(component)]
      .filter(Boolean)
      .join('\n\n'),
    actions: buildActionRow(component, context, updateTo),
  };
}

function remoteInline(text: unknown): string {
  return neutralizeCommandLinks(String(text)).replace(/`/g, "'");
}

/**
 * The hover for one input: remote-derived text in `details`, our Details link in `actions`.
 *
 * @param componentName  Name of the component the input belongs to.
 * @param parameter      The input's declaration from the component spec.
 * @param detailsTarget  Document and 0-based line of the include, for the Details link.
 */
export function buildInputHoverParts(
  componentName: string,
  parameter: ComponentParameter,
  detailsTarget: { documentUri: string; line: number },
): HoverMarkdownParts {
  const defaultValue =
    parameter.default !== undefined ? `\`${remoteInline(parameter.default)}\`` : '*None*';
  const description = neutralizeCommandLinks(parameter.description ?? '').trim();
  const details = [
    `## Input Parameter: \`${remoteInline(parameter.name)}\``,
    `*From component: **${neutralizeCommandLinks(componentName)}***`,
    description,
    `**Type:** ${neutralizeCommandLinks(parameter.type || 'string')}`,
    `**Required:** ${parameter.required ? 'Yes' : 'No'}`,
    `**Default Value:** ${defaultValue}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  const detailsUri = buildCommandUri(DETACH_HOVER_COMMAND, [detailsTarget.documentUri, detailsTarget.line]);
  return { details, actions: `[$(open-preview) Details](${detailsUri})` };
}

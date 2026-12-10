/**
 * `draft_component_include`: the `include:` entry for one component, pinned to its latest stable version, as YAML text.
 * The server never writes files; the agent adds the entry itself.
 */

import * as path from 'node:path';
import { latestStableVersion } from '../../providers/versionPreferences';
import { scopeTagsToComponent } from '../../services/component/tagScoping';
import { buildComponentReference } from '../../utils/componentReference';
import type { CatalogService } from '../catalog';
import { componentKey } from '../catalogDiscovery';
import { DEFAULT_CI_FILE } from '../prompts';
import type { JsonSchema } from '../protocol/types';
import { assertHostAllowed } from '../services';
import { ToolError, type Tool } from '../server';
import { parseComponentArgument, requestedVersion, type ComponentRef } from './componentRef';
import type { ToolContext } from './context';
import {
  formatIncludeBlock,
  formatIncludeEntry,
  isSafeReference,
  planInputs,
  validateProvidedInputs,
  type InputValue,
  type PlannedInput,
} from './includeDraft';
import { collectIncludedComponents } from './includedComponents';
import { cleanDefault, cleanList, cleanName, cleanNames, cleanText } from './sanitize';

const INPUT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    component: {
      type: 'string',
      description:
        'Component reference: the path from search_components, e.g. gitlab.com/components/opentofu/full-pipeline. An @version here is used as the pin.',
    },
    version: { type: 'string', description: 'Version to pin instead of the latest stable one. Overrides any @version in component.' },
    inputs: {
      type: 'object',
      description:
        'Input values you worked out from the repository, by input name. Each value is a string, number, boolean, or a list of those. Inputs you leave out keep their default, or get a TODO placeholder when they are required.',
    },
    includeOptionalInputs: { type: 'boolean', description: 'Also write every optional input that has a default, with that default. Default false.' },
    file: {
      type: 'string',
      description:
        "The CI file the entry is for, absolute or relative to the first workspace root. Default .gitlab-ci.yml. When the component is on the same GitLab host as that file's repository, the reference is written with $CI_SERVER_FQDN.",
    },
  },
  required: ['component'],
  additionalProperties: false,
};

const OUTPUT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    component: { type: 'string' },
    version: { type: 'string' },
    versionSource: { type: 'string', enum: ['latest-stable', 'requested'] },
    reference: { type: 'string' },
    yaml: { type: 'string' },
    entry: { type: 'string' },
    inputs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          type: { type: 'string' },
          required: { type: 'boolean' },
          source: { type: 'string', enum: ['provided', 'default', 'placeholder'] },
          description: { type: 'string' },
          options: { type: 'array' },
        },
        required: ['name', 'type', 'required', 'source', 'description'],
      },
    },
    placeholders: { type: 'array', items: { type: 'string' } },
    warnings: { type: 'array', items: { type: 'string' } },
    omittedOptionalInputs: { type: 'array', items: { type: 'string' } },
    alreadyIncluded: { type: 'boolean' },
    includedAt: {
      type: 'array',
      items: {
        type: 'object',
        properties: { file: { type: 'string' }, line: { type: 'integer' }, version: { type: 'string' } },
        required: ['file', 'line'],
      },
    },
  },
  required: ['component', 'version', 'versionSource', 'reference', 'yaml', 'entry', 'inputs', 'placeholders', 'omittedOptionalInputs', 'alreadyIncluded'],
};

interface PinnedVersion {
  version: string;
  versionSource: 'latest-stable' | 'requested';
}

/** Latest stable from a fresh version fetch; the catalog's value (as old as its listing) only when the fetch fails. */
async function latestStableOf(context: ToolContext, catalog: CatalogService, ref: ComponentRef): Promise<string> {
  let versions: string[];
  try {
    versions = await context.services.fetchVersions(ref);
  } catch (error) {
    const listed = (await catalog.find(ref))?.latestStable;
    if (listed) return listed;
    throw error;
  }
  const tagPattern = catalog.tagPatternFor(ref);
  const scoped = tagPattern ? scopeTagsToComponent(versions, ref.name, tagPattern) : versions;
  const found = latestStableVersion(scoped, { name: ref.name, tagPattern });
  if (found) return found;
  throw new ToolError(
    `No stable version (an X.Y.Z tag) was found for ${cleanName(ref.baseUrl)}. Call list_component_versions to see the tags, ask the user which version to pin, and pass it as version.`
  );
}

async function pinFor(
  context: ToolContext,
  catalog: CatalogService,
  ref: ComponentRef,
  versionGiven: boolean
): Promise<PinnedVersion> {
  if (versionGiven) return { version: ref.version, versionSource: 'requested' };
  return { version: await latestStableOf(context, catalog, ref), versionSource: 'latest-stable' };
}

function providedInputs(args: Record<string, unknown>): Map<string, InputValue> {
  const raw = typeof args.inputs === 'object' && args.inputs !== null ? Object.entries(args.inputs) : [];
  return new Map(raw as Array<[string, InputValue]>);
}

/** The server's own host as seen from the file the entry is for, or undefined. */
async function serverHostFor(context: ToolContext, file: unknown): Promise<string | undefined> {
  const resolved = typeof file === 'string' ? await context.workspace.resolve(file) : null;
  const [firstRoot] = context.workspace.roots();
  const target = resolved ?? (firstRoot === undefined ? undefined : path.join(firstRoot, DEFAULT_CI_FILE));
  if (target === undefined) return undefined;
  return (await context.repoContext.remoteContext(target)).gitlabInstance;
}

function describeWritten(input: PlannedInput): Record<string, unknown> {
  const options = cleanList(input.options);
  return {
    name: cleanName(input.name),
    type: cleanName(input.type),
    required: input.required,
    value: cleanDefault(input.value),
    source: input.source,
    description: cleanText(input.description),
    ...(options ? { options } : {}),
  };
}

export function createDraftComponentIncludeTool(context: ToolContext, catalog: CatalogService): Tool {
  return {
    definition: {
      name: 'draft_component_include',
      title: 'Draft component include',
      description:
        'Draft the include: entry for a GitLab CI/CD component, pinned to its exact latest stable version (or the version you pass). ' +
        'Required inputs are filled from the values you pass in inputs, then from spec defaults, and otherwise hold the placeholder ' +
        '"TODO: set value", listed in placeholders. Returns YAML text only: this server does not write files. Add entry to the ' +
        "file's include: list yourself (or use yaml for a file with no include: yet), replace every placeholder, then call validate_ci_file.",
      inputSchema: INPUT_SCHEMA,
      outputSchema: OUTPUT_SCHEMA,
      annotations: { title: 'Draft component include', readOnlyHint: true, openWorldHint: true },
    },
    run: async (args) => {
      const component = String(args.component);
      const requested = typeof args.version === 'string' ? args.version : undefined;
      const ref = parseComponentArgument(component, requested);
      const versionGiven = requestedVersion(component, requested) !== '';
      assertHostAllowed(context.isHostAllowed, ref);
      const { version, versionSource } = await pinFor(context, catalog, ref, versionGiven);

      const spec = await context.services.fetchComponent({ ...ref, version, url: `${ref.baseUrl}@${version}` });
      if (!spec) throw new ToolError(`No component found at ${ref.baseUrl}@${version}. Check the project path, component name, and version.`);
      const problem = validateProvidedInputs(spec.parameters, args.inputs);
      if (problem) throw new ToolError(problem);
      const plan = planInputs(spec.parameters, providedInputs(args), args.includeOptionalInputs === true);

      const host = new URL(ref.baseUrl).host;
      const reference = buildComponentReference(host, ref.sourcePath, ref.name, version, await serverHostFor(context, args.file));
      if (!isSafeReference(reference)) {
        throw new ToolError("The component reference or version has characters that can't be written in an include entry.");
      }
      const entry = formatIncludeEntry(reference, plan.written);
      const includedAt = (await collectIncludedComponents(context)).byKey.get(componentKey(ref));
      const first = includedAt?.[0];

      return {
        summary:
          `Draft include for ${cleanName(ref.name)}@${cleanName(version)}: ${plan.written.length} input(s) written, ${plan.placeholders.length} placeholder(s) to fill.` +
          (first ? ` It is already included at ${first.file} line ${first.line + 1}: don't add it twice unless the user wants a second copy.` : ''),
        data: {
          component: cleanName(`${host}/${ref.sourcePath}/${ref.name}`),
          version: cleanName(version),
          versionSource,
          reference,
          yaml: formatIncludeBlock(entry),
          entry,
          inputs: plan.written.map(describeWritten),
          placeholders: cleanNames(plan.placeholders),
          ...(plan.warnings.length > 0 ? { warnings: plan.warnings } : {}),
          omittedOptionalInputs: cleanNames(plan.omitted),
          alreadyIncluded: includedAt !== undefined,
          ...(includedAt ? { includedAt } : {}),
        },
      };
    },
  };
}

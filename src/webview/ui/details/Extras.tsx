import { useState } from 'preact/hooks';
import { Icon } from '../../views/icons';
import type { DetailsComponent, DetailsLinks } from './model';

/** The source path, dimmed, with Project and Template links that ask the host to open them. */
export function SourceLine({ component, links, onOpen }: {
  component: DetailsComponent;
  links: DetailsLinks;
  onOpen: (link: 'documentation' | 'templateFile') => void;
}) {
  return (
    <div class="source-line">
      <span class="source-path">{component.gitlabInstance}/{component.sourcePath}</span>
      {links.documentationUrl && (
        <button type="button" class="link-button link-with-icon" title={links.documentationUrl} onClick={() => onOpen('documentation')}>
          <Icon name="externalLink" size={12} /> Project
        </button>
      )}
      {links.templateFileUrl && (
        <button type="button" class="link-button link-with-icon" title={links.templateFileUrl} onClick={() => onOpen('templateFile')}>
          <Icon name="file" size={12} /> Template
        </button>
      )}
    </div>
  );
}

/** Summary, usage and notes from the component's spec header, when it has any. */
export function Context({ component }: { component: DetailsComponent }) {
  const { summary, usage, notes } = component;
  if (!summary && !usage && notes.length === 0) {
    return null;
  }
  return (
    <section class="section">
      <h2 class="section-title">Context</h2>
      {summary && <p class="context-line"><strong>Summary</strong> {summary}</p>}
      {usage && <p class="context-line"><strong>Usage</strong> {usage}</p>}
      {notes.length > 0 && (
        <ul class="context-notes">
          {notes.map(note => <li>{note}</li>)}
        </ul>
      )}
    </section>
  );
}

/** The component's raw YAML, folded away until asked for. */
export function RawYaml({ yaml }: { yaml: string }) {
  const [open, setOpen] = useState(false);
  if (!yaml) {
    return null;
  }
  return (
    <section class="section">
      <button type="button" class="disclosure" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <Icon name={open ? 'chevronDown' : 'chevronRight'} size={14} />
        <span class="section-title">Raw YAML</span>
      </button>
      {open && <pre class="preview">{yaml}</pre>}
    </section>
  );
}

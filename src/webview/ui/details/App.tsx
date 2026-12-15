import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Markdown } from '../common/Markdown';
import type { HostApi } from '../hostApi';
import { Context, RawYaml, SourceLine } from './Extras';
import { Header } from './Header';
import { InputsSection } from './InputsSection';
import {
  initialForm, newerVersion, previewSnippet, reconcileForm, selectionsOf, versionChoices,
  type DetailsComponent, type DetailsHostMessage, type DetailsLinks, type DetailsState, type InputField, type InputForm,
} from './model';
import { Preview } from './Preview';
import { readDetailsViewState, restoreForm, toDetailsViewState } from './viewState';

/** How long to wait before auto-fetching versions, letting the first paint settle. */
const AUTO_FETCH_DELAY_MS = 500;

type Status = { text: string; isError: boolean } | null;

/**
 * The component details panel: a sticky header, the description, an inputs form, and a live preview of the YAML Insert
 * will write. The host sends the starting state in the document and later changes as messages.
 *
 * @param props.host  The webview's channel to the extension host.
 * @param props.state The starting state embedded in the document.
 * @returns           The app's element tree.
 */
export function App({ host, state }: { host: HostApi; state: DetailsState }) {
  const [component, setComponent] = useState<DetailsComponent>(state.component);
  const [links, setLinks] = useState<DetailsLinks>(state.links);
  const [versions, setVersions] = useState<readonly string[]>(state.availableVersions);
  const restored = useRef(readDetailsViewState(host.getState())).current;
  const [selected, setSelected] = useState(restored.selected ?? state.component.version);
  const [form, setForm] = useState<InputForm>(() => restoreForm(
    initialForm(state.component.parameters, state.initialInputs), restored));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const loaded = useRef(state.versionsLoaded);

  const choices = useMemo(() => versionChoices(versions, component), [versions, component]);
  const newer = useMemo(() => newerVersion(choices, selected), [choices, selected]);
  const preview = useMemo(
    () => previewSnippet(component, selected, form, state.serverFqdn),
    [component, selected, form, state.serverFqdn],
  );

  const refreshVersions = () => {
    setBusy(true);
    setStatus(null);
    host.postMessage({ command: 'fetchVersions' });
  };

  useEffect(() => host.setState(toDetailsViewState(selected, form)), [host, selected, form]);

  // A restored panel may have been on another version than the one the document opened with.
  useEffect(() => {
    if (selected !== state.component.version) {
      host.postMessage({ command: 'versionChanged', selectedVersion: selected });
    }
  }, []);

  useEffect(() => {
    if (loaded.current) {
      return undefined;
    }
    const timer = setTimeout(refreshVersions, AUTO_FETCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent<DetailsHostMessage>) => {
      const message = event.data;
      switch (message?.command) {
        case 'versionsLoaded':
          loaded.current = true;
          setVersions(message.versions);
          setBusy(false);
          setStatus(null);
          break;
        case 'versionsError':
          setBusy(false);
          setStatus({ text: `Could not load versions: ${message.error || 'unknown error'}`, isError: true });
          break;
        case 'componentDetailsUpdated':
          setComponent(message.component);
          setLinks(message.links);
          setForm(previous => reconcileForm(previous, message.component.parameters));
          setBusy(false);
          setStatus(null);
          break;
        case 'versionChangeError':
          setBusy(false);
          setStatus({ text: `Could not load that version: ${message.error || 'unknown error'}`, isError: true });
          break;
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const selectVersion = (tag: string) => {
    setSelected(tag);
    setBusy(true);
    setStatus(null);
    host.postMessage({ command: 'versionChanged', selectedVersion: tag });
  };
  const changeInput = (name: string, field: InputField) => setForm(previous => new Map(previous).set(name, field));
  const insert = () => host.postMessage({
    command: 'insertComponent', version: selected, inputs: selectionsOf(component.parameters, form),
  });

  return (
    <div class="details">
      <Header
        name={component.name}
        choices={choices}
        selected={selected}
        newer={newer}
        busy={busy}
        status={status}
        canInsert={selected !== ''}
        onSelect={selectVersion}
        onRefreshVersions={refreshVersions}
        onInsert={insert}
      />
      <main class="content">
        {component.description && <Markdown class="description" text={component.description} />}
        <SourceLine component={component} links={links} onOpen={link => host.postMessage({ command: 'openLink', link })} />
        <Context component={component} />
        <InputsSection parameters={component.parameters} form={form} onChange={changeInput} />
        <Preview text={preview} onCopy={text => host.postMessage({ command: 'copyText', text })} />
        <RawYaml yaml={component.rawYaml} />
      </main>
    </div>
  );
}

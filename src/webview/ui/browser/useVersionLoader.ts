import { useCallback, useRef, useState } from 'preact/hooks';
import type { BrowserComponent, BrowserHostMessage } from '../../../providers/componentBrowserMessages';
import type { HostApi } from '../hostApi';
import { createRequestTracker } from './requestTracker';
import { versionKey, type VersionInfo } from './versions';

/** How many version lookups may be in flight at once, so opening a big project does not fire them all together. */
const MAX_IN_FLIGHT = 4;

/**
 * Fetches component versions through the host, a few at a time, and keeps what comes back.
 *
 * @param host The webview's channel to the extension host.
 * @returns    `infos` (fetch state by component), `request` (queue components, skipping any already asked for),
 *             `retry` (ask again after a failure), and `handle` (feed it the host's version messages).
 */
export function useVersionLoader(host: HostApi) {
  const [infos, setInfos] = useState<ReadonlyMap<string, VersionInfo>>(new Map());
  const queue = useRef<BrowserComponent[]>([]);
  const requests = useRef(createRequestTracker());
  const asked = useRef(new Set<string>());

  const pump = useCallback(() => {
    while (requests.current.inFlight() < MAX_IN_FLIGHT && queue.current.length > 0) {
      const component = queue.current.shift() as BrowserComponent;
      const generation = requests.current.start();
      host.postMessage({
        command: 'fetchVersions',
        generation,
        componentName: component.name,
        sourcePath: component.sourcePath,
        gitlabInstance: component.gitlabInstance,
      });
    }
  }, [host]);

  const request = useCallback((components: readonly BrowserComponent[]) => {
    const fresh = components.filter(component => !asked.current.has(versionKey(component)));
    if (fresh.length === 0) {
      return;
    }
    fresh.forEach(component => asked.current.add(versionKey(component)));
    setInfos(previous => new Map([
      ...previous,
      ...fresh.map((component): [string, VersionInfo] => [
        versionKey(component), { status: 'loading', versions: [], defaultVersion: '' },
      ]),
    ]));
    queue.current.push(...fresh);
    pump();
  }, [pump]);

  const retry = useCallback((component: BrowserComponent) => {
    asked.current.delete(versionKey(component));
    request([component]);
  }, [request]);

  /** Forget everything fetched, for when a new tree replaces the old one. */
  const reset = useCallback(() => {
    asked.current = new Set();
    queue.current = [];
    requests.current.reset();
    setInfos(new Map());
  }, []);

  const handle = useCallback((message: BrowserHostMessage) => {
    if (message.command !== 'versionsLoaded' && message.command !== 'versionsError') {
      return;
    }
    if (!requests.current.settle(message.generation)) {
      return;
    }
    const key = versionKey({
      gitlabInstance: message.gitlabInstance, sourcePath: message.sourcePath, name: message.componentName,
    });
    const info: VersionInfo = message.command === 'versionsLoaded'
      ? { status: 'loaded', versions: message.versions, defaultVersion: message.defaultVersion }
      : { status: 'error', versions: [], defaultVersion: '' };
    setInfos(previous => new Map(previous).set(key, info));
    pump();
  }, [pump]);

  return { infos, request, retry, reset, handle };
}

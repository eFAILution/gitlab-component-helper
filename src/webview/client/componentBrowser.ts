/**
 * Client script for the Component Browser. Mounts the Preact app into `#root`; the app talks to the extension host by
 * message and keeps its own state with `getState`/`setState`.
 */

import { h, render } from 'preact';
import { App } from '../ui/browser/App';

const root = document.getElementById('root');
if (root) {
  root.replaceChildren();
  render(h(App, { host: acquireVsCodeApi() }), root);
}

export {};

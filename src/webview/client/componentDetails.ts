/**
 * Client script for the component details panel. Reads the starting state the document embedded and mounts the Preact
 * app into `#root`; later changes arrive as messages from the extension host.
 */

import { h, render } from 'preact';
import { App } from '../ui/details/App';
import type { DetailsState } from '../ui/details/model';

const root = document.getElementById('root');
const bootstrap = document.getElementById('details-bootstrap');
if (root && bootstrap?.textContent) {
  const state: DetailsState = JSON.parse(bootstrap.textContent);
  root.replaceChildren();
  render(h(App, { host: acquireVsCodeApi(), state }), root);
}

export {};

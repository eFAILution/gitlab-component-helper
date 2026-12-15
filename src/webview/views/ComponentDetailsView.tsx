import type { DetailsState } from '../ui/details/model';
import { JsonScript, Page, PageAssets } from './Page';

export interface ComponentDetailsViewProps extends PageAssets {
  name: string;
  state: DetailsState;
}

/**
 * The details panel's document, shared by the Component Browser's Details button and the hover's "Open in Detailed
 * View". It carries the starting state as JSON and an empty `#root`; the client script draws everything, so a version
 * switch or an inputs edit never reloads the document.
 *
 * @param props.name  The component's name, for the tab title.
 * @param props.state The panel's starting state.
 * @returns           The page element, for `renderDocument`.
 */
export function ComponentDetailsView({ name, state, ...assets }: ComponentDetailsViewProps) {
  return (
    <Page title={`Component: ${name}`} {...assets}>
      <div id="root"></div>
      <JsonScript id="details-bootstrap" nonce={assets.nonce} data={state} />
    </Page>
  );
}

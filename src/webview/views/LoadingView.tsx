import { Page, PageAssets } from './Page';

/**
 * The Component Browser's document, rendered once per panel: a `#root` holding the loading state until the client
 * script mounts the app into it. Everything after that arrives as messages, so the document is never swapped.
 *
 * @param assets The document's CSP source, nonce, stylesheet and client script.
 * @returns      The page element, for `renderDocument`.
 */
export function LoadingView(assets: PageAssets) {
  return (
    <Page title="GitLab CI/CD Components" {...assets}>
      <div id="root">
        <div class="state state-loading" role="status">
          <span class="spinner spinner-large"></span>
          <p>Loading GitLab CI/CD components...</p>
        </div>
      </div>
    </Page>
  );
}

/** The slice of VS Code's webview API the UI uses, so components and tests do not depend on `acquireVsCodeApi`. */
export interface HostApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

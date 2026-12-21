// The script handle: `window.__snow` lets browser tests and the screenshot
// script read the app's state and drive the stage. It exists only in the dev
// server or when the URL carries `?debug`; in a normal visit nothing is exposed.

declare global {
  interface Window {
    __snow?: Record<string, unknown>;
  }
}

/** True when the handle is on: the dev server, or `?debug` in the URL. */
export const debugEnabled: boolean =
  import.meta.env.DEV || new URLSearchParams(window.location.search).has('debug');

/** Creates the handle, empty, when it is on. Call once at start-up. */
export function installDebug(): void {
  if (debugEnabled) window.__snow ??= {};
}

/** Adds an object to the handle under `name` (the store, the stage) when it is on. */
export function exposeDebug(name: string, value: unknown): void {
  if (window.__snow) window.__snow[name] = value;
}

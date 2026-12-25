// Which page this is. The dock is a further window of the app's own surface (ADR 0441, ADR 0531):
// the main page opens it, writes its window key to dock.json and tells it over a channel of the
// app's origin, so the page whose instance is that key draws the dock and every other the window.
import { HOME } from "../store.js";

export const DOCK_FILE = `${HOME}/dock.json`;
export const ENGINES_FILE = `${HOME}/engines.json`;
/** The channel the app's pages talk on: "dock" names the dock's key, "models" asks for a look. */
export const CHANNEL = "endue.local-models";
/** How long a page opened just after a dock was asked for waits to be told it is the dock. */
export const WAIT_MS = 2000;
/** How long a dock asked for counts as being opened. */
const OPENING_MS = 10_000;

/**
 * @typedef {{ instance?: string, opening?: number, place?: { x: number, y: number } }} Kept
 *   What dock.json keeps: the dock's window key, when one was last asked for, and where it was.
 * @typedef {{ post(message: unknown): void, close(): void, onmessage: ((e: MessageEvent) => void) | null }} Channel
 */

/** The app's channel, or one that carries nothing where the page has none. @returns {Channel} */
export function channelOf() {
  const Make = globalThis.BroadcastChannel;
  if (Make) {
    const c = new Make(CHANNEL);
    return {
      post: (m) => c.postMessage(m),
      close: () => c.close(),
      set onmessage(fn) {
        c.onmessage = fn;
      },
      get onmessage() {
        return c.onmessage;
      },
    };
  }
  return { post() {}, close() {}, onmessage: null };
}

/**
 * Whether this page is the dock: the app's first window never is; a further one is when dock.json
 * names it, or when the main page says so while a dock is being opened.
 * @param {{
 *   appId: string,
 *   instance: string,
 *   read: () => Promise<Kept | undefined>,
 *   channel: Channel,
 *   clock: { now(): number, setTimeout(fn: () => void, ms: number): any },
 * }} o
 * @returns {Promise<boolean>}
 */
export async function isDock({ appId, instance, read, channel, clock }) {
  if (!instance || instance === appId) return false;
  const told = new Promise((resolve) => {
    channel.onmessage = (e) => {
      if (e.data?.dock === instance) resolve(true);
    };
  });
  const kept = await read().catch(() => undefined);
  if (kept?.instance === instance) return true;
  if (!kept?.opening || clock.now() - kept.opening > OPENING_MS) return false;
  const late = new Promise((resolve) => clock.setTimeout(() => resolve(false), WAIT_MS));
  const again = told.then(() => true);
  const answer = await Promise.race([again, late]);
  channel.onmessage = null;
  return answer === true || (await read().catch(() => undefined))?.instance === instance;
}

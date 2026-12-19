// Which Mac window each picture window of the desk shows. A card's "Keep on the desk" queues the
// window in the setting `opening` and opens another window of the app; that window takes the oldest
// queued one and keeps it under its key in the setting `pictures`, where it finds it again later. A picture finds its Mac
// window by id, then, once the app was restarted and the ids are new, by app and title. Pure.
import { appKey, isCard } from "./windows.js";

/** How long a queued picture waits for its window to take it. */
export const QUEUED_MS = 60_000;
/** The most pictures kept: the oldest go first. */
export const KEPT = 32;

/**
 * @typedef {import("./windows.js").MacWindow} MacWindow
 * @typedef {{ window: number, app: string, bundleId?: string, title: string }} Picture
 * @typedef {Picture & { at: number }} Queued
 */

/** A picture from a card or a listed window. */
export const pictureOf = (/** @type {MacWindow | import("./windows.js").Card} */ window) => ({
  window: window.id,
  app: window.app,
  ...(window.bundleId ? { bundleId: window.bundleId } : {}),
  title: window.title ?? "",
});

const isPicture = (/** @type {any} */ value) =>
  value &&
  Number.isInteger(value.window) &&
  typeof value.app === "string" &&
  typeof value.title === "string";

/** The setting `pictures` read back: picture windows by key, anything malformed left out. */
export function readPictures(/** @type {unknown} */ value) {
  /** @type {Record<string, Picture>} */
  const out = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, picture] of Object.entries(value)) if (isPicture(picture)) out[key] = picture;
  return out;
}

/** The setting `opening` read back: the queue, oldest first, without those too old to take. */
export function readQueue(/** @type {unknown} */ value, /** @type {number} */ now) {
  if (!Array.isArray(value)) return /** @type {Queued[]} */ ([]);
  return value.filter(
    (entry) => isPicture(entry) && Number.isFinite(entry.at) && now - entry.at < QUEUED_MS,
  );
}

/**
 * What window `key` shows: the oldest queued picture, which it takes, else its own from before.
 * The queue goes first: a key can come back for a new window once its old one is closed, and a
 * queued picture lives a few seconds, between a press and the window it opens.
 * @param {Record<string, Picture>} pictures
 * @param {readonly Queued[]} queue
 * @param {string} key
 * @returns {{ picture?: Picture, pictures: Record<string, Picture>, queue: Queued[], took: boolean }}
 */
export function claim(pictures, queue, key) {
  const [first, ...rest] = queue;
  if (!first) {
    const own = pictures[key];
    return { ...(own ? { picture: own } : {}), pictures, queue: [], took: false };
  }
  const { at: _at, ...picture } = first;
  const { [key]: _old, ...others } = pictures;
  const kept = Object.entries({ ...others, [key]: picture }).slice(-KEPT);
  return { picture, pictures: Object.fromEntries(kept), queue: rest, took: true };
}

/**
 * The Mac window a picture shows now: by id, else by app and title, else by app alone when that
 * app has one window; none once it is closed.
 * @param {Picture} picture
 * @param {readonly MacWindow[]} windows
 */
export function findWindow(picture, windows) {
  const cards = windows.filter(isCard);
  const byId = cards.find((w) => w.id === picture.window);
  if (byId) return byId;
  const same = cards.filter((w) => appKey(w) === appKey(picture));
  return (
    same.find((w) => (w.title ?? "") === picture.title) ?? (same.length === 1 ? same[0] : undefined)
  );
}

// The Mac's windows as cards: which of computer.windows' list the person would call a window, grouped
// by app in the order the apps were last used. Pure: the list in, the groups out.

/** The smallest window that gets a card, in points: smaller ones are palettes, tips and badges. */
export const SMALLEST = { width: 120, height: 80 };

/**
 * @typedef {{ x: number, y: number, width: number, height: number }} Frame
 * @typedef {{ id: number, pid: number, app: string, bundleId?: string, title?: string,
 *   bounds: Frame, layer: number, onScreen: boolean, desk?: boolean }} MacWindow
 * @typedef {{ id: number, app: string, bundleId?: string, title: string, bounds: Frame,
 *   away: boolean }} Card
 * @typedef {{ key: string, app: string, cards: Card[] }} Group
 */

/** The app a window belongs to, by bundle id, or by name when it has none. */
export const appKey = (/** @type {{ app: string, bundleId?: string }} */ window) =>
  window.bundleId ?? window.app;

/**
 * Whether a listed window is one the person would call a window: a normal one (layer 0) of another
 * app, big enough, and on screen, or away (in the Dock, on another desktop) with a title to name it.
 * @param {MacWindow} window
 */
export function isCard(window) {
  if (window.desk || window.layer !== 0) return false;
  const { width, height } = window.bounds;
  if (width < SMALLEST.width || height < SMALLEST.height) return false;
  return window.onScreen || Boolean(window.title);
}

/**
 * The cards, grouped by app: apps in the order of their frontmost window (the one used last
 * first), each app's windows front to back, those away after the ones on screen.
 * @param {readonly MacWindow[]} windows front to back, as computer.windows lists them
 * @returns {Group[]}
 */
export function cardsOf(windows) {
  /** @type {Map<string, Group>} */
  const groups = new Map();
  for (const window of windows) {
    if (!isCard(window)) continue;
    const key = appKey(window);
    let group = groups.get(key);
    if (!group) {
      group = { key, app: window.app, cards: [] };
      groups.set(key, group);
    }
    group.cards.push({
      id: window.id,
      app: window.app,
      ...(window.bundleId ? { bundleId: window.bundleId } : {}),
      title: window.title ?? "",
      bounds: window.bounds,
      away: !window.onScreen,
    });
  }
  const list = [...groups.values()];
  for (const group of list) group.cards.sort((a, b) => Number(a.away) - Number(b.away));
  return list;
}

/** Every card of the groups, in order. */
export const allCards = (/** @type {readonly Group[]} */ groups) =>
  groups.flatMap((group) => group.cards);

// What the app keeps as its surface state (ctx.state). A draw asks for it to be kept each time;
// only what differs from what was kept last is sent to the desk. No DOM.

/**
 * What comes back at the next start (database.js): the connection on screen, the explorer's open
 * rows, and what each of `lists` held.
 * @typedef {{ current?: string | null, expanded?: string[], consoles?: unknown, panels?: unknown, sessions?: unknown }} Kept
 */

/**
 * @param {{ set(value: unknown): void }} state
 */
export function createSurfaceState(state) {
  let kept = "";
  /** Keep `fields`, and each of `lists` that holds anything. */
  return (
    /** @type {Record<string, unknown>} */ fields,
    /** @type {Record<string, unknown[]>} */ lists,
  ) => {
    const held = Object.entries(lists).filter(([, list]) => list.length);
    const next = { ...fields, ...Object.fromEntries(held) };
    const text = JSON.stringify(next);
    if (text === kept) return;
    kept = text;
    state.set(next);
  };
}

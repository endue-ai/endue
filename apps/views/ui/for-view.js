// Whom desk.views' calls are made for (ADR 0948). desk.views draws views others write, so the core
// checks each call it makes for one against that view: a saved view is named by its id, and the
// app that supplies it when one does (the core looks the supplier up again), a view handed inline by
// whoever handed it, and the engine's own affordances (the palette, a window, the connectors view,
// its own commands) by the engine. Every call for a view goes through here, and none goes without one.

/**
 * @typedef {import("@endue-ai/bridge").ViewFor} ViewFor
 * @typedef {import("@endue-ai/bridge").ViewGetResult} ViewGetResult
 * @typedef {import("@endue-ai/bridge").ItemQuery} ItemQuery
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 */

/** A saved view as view.get answered it: its id, and its app when an app supplies it. */
export const savedFor = (/** @type {string} */ id, /** @type {ViewGetResult} */ found) =>
  /** @type {ViewFor} */ ({
    id,
    ...(found.source === "app" && found.app ? { app: found.app } : {}),
  });

/** A view handed inline (a preview), by whoever handed it: the desk when no one did. */
export const handedFor = (/** @type {{ caller?: string } | undefined} */ from) =>
  /** @type {ViewFor} */ ({ by: from?.caller ?? "desk" });

/** @param {ViewFor | undefined} view */
const need = (view) => {
  if (!view) throw new Error("desk.views names the view each call is made for.");
  return view;
};

/** @param {AppContext} ctx */
export function forView(ctx) {
  /** The engine's own affordances, which no view's word starts. @type {ViewFor} */
  const own = { by: ctx.appId };
  return {
    own,
    /** @param {ItemQuery} query @param {ViewFor | undefined} view */
    query: (query, view) => ctx.data.query(query, { view: need(view) }),
    /** @param {ItemQuery} query @param {() => void} listener @param {ViewFor | undefined} view */
    subscribe: (query, listener, view) => ctx.data.subscribe(query, listener, { view: need(view) }),
    /**
     * @param {string} id @param {Record<string, unknown>} args
     * @param {ViewFor | undefined} view @param {string} [made] the caller it is made for
     */
    run: (id, args, view, made) =>
      ctx.commands.run(id, args, { view: need(view), ...(made ? { onBehalfOf: made } : {}) }),
  };
}

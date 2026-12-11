// What needs the person, as numbers (ADR 0542): Needs you's counting rules over the runs at a time,
// the same rules and model the board draws, so `desk.fleet.attention` always equals the list.

/**
 * @typedef {import("@endue-ai/bridge").UniversalView} UniversalView
 * @typedef {import("@endue-ai/bridge").UniversalData} UniversalData
 * @typedef {{ rowsOf: typeof import("@endue-ai/ui").rowsOf,
 *   attentionOf: typeof import("@endue-ai/ui").attentionOf,
 *   fillArgs: typeof import("@endue-ai/app-sdk").fillArgs }} Lib what @endue-ai/ui and the SDK
 *   lend the page
 * @typedef {{ waiting: number, failed: number, quiet: number, unseen: number, total: number,
 *   changesAt?: string }} Attention
 */

/**
 * Needs you over the runs at a time: the same rules and model the board draws.
 * @param {Lib} lib
 * @param {UniversalView} view
 * @param {UniversalData | null} data
 * @param {{ now: number, params: Record<string, unknown>, seen: ReadonlySet<string> }} at
 */
export function modelAt(lib, view, data, { now, params, seen }) {
  const rows = lib.rowsOf(data, { ...(view.map ? { map: view.map } : {}), now });
  const scope = { now, params, seen: (/** @type {{ id: string }} */ row) => seen.has(row.id) };
  return lib.attentionOf(rows, view.options?.rules ?? [], scope);
}

/**
 * How many runs each reason holds, and when the clock alone changes that next.
 * @param {ReturnType<Lib["attentionOf"]>} model
 * @returns {Attention}
 */
export function countOf(model) {
  const counts = model.counts;
  return {
    waiting: counts.waiting ?? 0,
    failed: counts.failed ?? 0,
    quiet: counts.quiet ?? 0,
    unseen: counts.done ?? 0,
    total: model.total,
    ...(model.changesAt === undefined
      ? {}
      : { changesAt: new Date(model.changesAt).toISOString() }),
  };
}

/**
 * The count at a time.
 * @param {Lib} lib
 * @param {UniversalView} view
 * @param {UniversalData | null} data
 * @param {{ now: number, params: Record<string, unknown>, seen: ReadonlySet<string> }} at
 * @returns {Attention}
 */
export const attentionAt = (lib, view, data, at) => countOf(modelAt(lib, view, data, at));

/** Whether two answers say the same. @param {Attention | null} a @param {Attention} b */
export const sameAttention = (a, b) => JSON.stringify(a) === JSON.stringify(b);

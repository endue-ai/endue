// What an act tells the agent (ADR 0897): what it did and in which app, what the desk saw after it,
// and, when that is not a change, not to do it again before she looked.

/** What to do after an act the desk saw nothing come of, or could not tell of. */
const NEXT = {
  same: "Nothing changed. Look before you act again, and try another way than this one.",
  unsure: "It may have gone through. Look before you act again; never repeat it unseen.",
};

/**
 * @param {any} result what computer.* answered
 * @param {{ value?: unknown }} [more]
 */
export function done(result, more = {}) {
  const { summary, app, outcome, note } = result;
  const next = NEXT[/** @type {keyof typeof NEXT} */ (outcome)];
  return {
    summary,
    ...(outcome ? { outcome } : {}),
    ...(note ? { note } : {}),
    ...(typeof more.value === "string" ? { value: more.value } : {}),
    ...(next ? { next } : {}),
    ...(app ? { app: { name: app.name, bundleId: app.bundleId, pid: app.pid } } : {}),
  };
}

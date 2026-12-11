// What the person marked as usual for an owner: a network, or an address the database places in none.
// A mark covers both rules of the usual set, joins it without feeding the baseline, is listed under
// "Marked as usual" and is undone there. Kept in the app's store.

const KEY = "marked";
/** How many marks are kept; the oldest go first. */
const KEEP = 1_000;

/** @typedef {{ set: string, value: string, label: string }} Mark */

/** @param {{ call(method: string, params: any): Promise<any> }} bridge */
export function createMarked(bridge) {
  /** @type {Mark[]} */
  let marks = [];
  /** @type {Promise<void> | undefined} */
  let loading;
  /** @type {Set<() => void>} */
  const heard = new Set();
  const tell = () => {
    for (const hear of heard) hear();
  };
  const save = () => bridge.call("store.set", { key: KEY, value: { v: 1, marks } }).catch(() => {});
  const same = (/** @type {Mark} */ one, /** @type {string} */ set, /** @type {string} */ value) =>
    one.set === set && one.value === value;

  async function read() {
    const { value } = await bridge.call("store.get", { key: KEY }).catch(() => ({}));
    if (value?.v !== 1 || !Array.isArray(value.marks)) return;
    const fits = (/** @type {any} */ one) =>
      ["set", "value", "label"].every((field) => typeof one?.[field] === "string");
    marks = [...value.marks.filter(fits), ...marks].slice(-KEEP);
    tell();
  }

  return {
    /** Read what was kept, once. */
    load: () => (loading ??= read()),
    /** Whether an owner's network or address is marked. @param {string} set @param {Array<string | undefined>} values */
    covers: (set, values) =>
      marks.some((one) => values.some((value) => value && same(one, set, value))),
    /** @param {Mark} mark */
    mark(mark) {
      if (marks.some((one) => same(one, mark.set, mark.value))) return;
      marks = [...marks, mark].slice(-KEEP);
      void save();
      tell();
    },
    /** @param {string} set @param {string} value */
    unmark(set, value) {
      marks = marks.filter((one) => !same(one, set, value));
      void save();
      tell();
    },
    list: () => [...marks],
    /** @param {() => void} hear */
    on: (hear) => heard.add(hear),
  };
}

/** @typedef {ReturnType<typeof createMarked>} Marked */

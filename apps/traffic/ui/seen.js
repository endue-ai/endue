// Which networks each owner has reached before, kept in the app's store: one reached for the first time
// is New until its row is opened, across reloads. A network is its number when the database knows it,
// else the address.
import { placeOf } from "./journal-lines.js";

const KEY = "seen";
/** How many are kept; the oldest go first. */
const KEEP = 5_000;

/** What tells an owner's first time at a network. @param {import("@endue-ai/owners/types.js").Owner} owner @param {string} address @param {import("./places.js").Answer | undefined} where */
export function seenKeyOf(owner, address, where) {
  const number = where && typeof where === "object" ? where.network?.number : undefined;
  return placeOf(owner, number ? `AS${number}` : address);
}

/** @param {{ call(method: string, params: any): Promise<any> }} bridge */
export function createSeen(bridge) {
  /** @type {Map<string, "new" | "seen">} */
  let kept = new Map();
  let loaded = false;
  /** @type {Promise<void> | undefined} */
  let loading;

  const save = () =>
    bridge
      .call("store.set", { key: KEY, value: { v: 1, keys: [...kept].slice(-KEEP) } })
      .catch(() => {});

  return {
    /** Read what was kept. */
    load() {
      loading ??= bridge
        .call("store.get", { key: KEY })
        .then((answer) => {
          const keys = answer?.value?.v === 1 ? answer.value.keys : [];
          kept = new Map(
            Array.isArray(keys)
              ? keys.filter(([, state]) => state === "new" || state === "seen")
              : [],
          );
        })
        .catch(() => {})
        .finally(() => {
          loaded = true;
        });
      return loading;
    },
    /** Whether the store is read. */
    loaded: () => loaded,
    /** Meet a network: true the first time ever. @param {string} key */
    meet(key) {
      if (!loaded || kept.has(key)) return false;
      kept.set(key, "new");
      if (kept.size > KEEP) kept.delete(/** @type {string} */ (kept.keys().next().value));
      void save();
      return true;
    },
    /** @param {string} key */
    isNew: (key) => kept.get(key) === "new",
    /** Its row was opened: it is New no more. @param {string} key */
    open(key) {
      if (kept.get(key) !== "new") return;
      kept.set(key, "seen");
      void save();
    },
  };
}

/**
 * When each shell storage key was last written, and the keys erased while the desk runs (ADR
 * 0667). The shell storage keeps no times, so the desk wraps it once where it makes its context
 * (`stampWrites`): every write stamps its key, and the stamps are kept under `keeps-written` a
 * second after a change. A key erased here is set to null and not written again until the desk
 * restarts, so a module that still holds the old value in memory cannot save it back.
 */

export const WRITTEN_KEY = "keeps-written";
const SAVE_MS = 1000;

export interface ShellStorage {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
}

interface Stamps {
  inner: ShellStorage;
  written: Record<string, number>;
  loaded: Promise<void>;
  /** Erased while the desk runs: their writes wait for a restart. */
  erased: Set<string>;
  saving?: ReturnType<typeof setTimeout>;
}

const stamps = new WeakMap<object, Stamps>();
/** Keys erased in a storage that was never wrapped (tests, a page without the desk). */
const bare = new WeakMap<object, Set<string>>();

const timesOf = (value: unknown): Record<string, number> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const times: Record<string, number> = {};
  for (const [key, at] of Object.entries(value))
    if (typeof at === "number" && Number.isFinite(at)) times[key] = at;
  return times;
};

/** `inner`, with each write's time kept and erased keys held until a restart. */
export function stampWrites(inner: ShellStorage, wall: () => number): ShellStorage {
  const state: Stamps = { inner, written: {}, erased: new Set(), loaded: Promise.resolve() };
  state.loaded = inner
    .get<unknown>(WRITTEN_KEY)
    .then((kept) => {
      state.written = { ...timesOf(kept), ...state.written };
    })
    .catch(() => {});
  const save = () => {
    clearTimeout(state.saving);
    state.saving = setTimeout(() => {
      void inner.set(WRITTEN_KEY, { ...state.written }).catch(() => {});
    }, SAVE_MS);
  };
  const storage: ShellStorage = {
    get: <T>(key: string) => inner.get<T>(key),
    set: async (key, value) => {
      if (state.erased.has(key)) return;
      await inner.set(key, value);
      if (key === WRITTEN_KEY) return;
      state.written[key] = wall();
      save();
    },
  };
  stamps.set(storage, state);
  return storage;
}

/** When each key was last written, as far as this desk saw. */
export async function writtenAt(storage: ShellStorage): Promise<Record<string, number>> {
  const state = stamps.get(storage);
  if (!state) return {};
  await state.loaded;
  return { ...state.written };
}

/** Erase `key`: null now, and no write until the desk restarts. */
export async function eraseKey(storage: ShellStorage, key: string): Promise<void> {
  const state = stamps.get(storage);
  if (!state) {
    await storage.set(key, null);
    const keys = bare.get(storage) ?? new Set<string>();
    keys.add(key);
    bare.set(storage, keys);
    return;
  }
  state.erased.add(key);
  await state.inner.set(key, null);
  await state.loaded;
  delete state.written[key];
  void state.inner.set(WRITTEN_KEY, { ...state.written }).catch(() => {});
}

/** Whether `key` was erased since the desk started. */
export const erasedNow = (storage: ShellStorage, key: string): boolean =>
  stamps.get(storage)?.erased.has(key) ?? bare.get(storage)?.has(key) ?? false;

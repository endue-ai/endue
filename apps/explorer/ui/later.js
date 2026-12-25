// A value saved a moment after it last changed: one write for a run of changes, none when it ends
// where it began. `flush` saves what waits now, as the page goes.

/**
 * @template T
 * @param {(value: T) => Promise<unknown>} save
 * @param {number} [ms]
 */
export function createLater(save, ms = 400) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {T | undefined} */
  let waiting;
  let saved = "";

  const flush = async () => {
    clearTimeout(timer);
    const value = waiting;
    waiting = undefined;
    if (value === undefined) return;
    const text = JSON.stringify(value);
    if (text === saved) return;
    saved = text;
    await save(value);
  };
  return {
    set: (/** @type {T} */ value) => {
      waiting = value;
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), ms);
    },
    flush,
  };
}

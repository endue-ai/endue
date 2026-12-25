// The selection's count, sum and average. A drag changes the selection many times a second and a
// whole column is a million cells: the first cells are counted at once, so a small range shows as
// it is selected, and the rest in slices once the selection rests.
const REST = 120;

/** @typedef {{ count: number, sum: number, average: number }} Sums */

/** @param {(sums: Sums | undefined) => void} show */
export function createStats(show) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @param {Generator<void, Sums | undefined>} steps @param {number} wait */
  const run = (steps, wait) => {
    const { done, value } = steps.next();
    show(value || undefined);
    if (!done) timer = setTimeout(run, wait, steps, 0);
  };
  return {
    count(/** @type {Generator<void, Sums | undefined>} */ steps) {
      clearTimeout(timer);
      run(steps, REST);
    },
    clear() {
      clearTimeout(timer);
      show(undefined);
    },
  };
}

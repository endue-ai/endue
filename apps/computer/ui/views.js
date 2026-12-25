// What each asker was shown (ADR 0898). Eris goes on with several requests at once, so the pictures
// and the elements of one are kept apart from another's: "the newest picture" is the newest of that
// request. A request starts with what its asker saw last, for "click the second one" right after.
import { createPictures } from "./pictures.js";
import { createSeen } from "./seen.js";

/** The most requests kept at once, the oldest dropped first. */
const KEPT = 16;

/**
 * @typedef {{ pictures: import("./pictures.js").Pictures, seen: import("./seen.js").Seen,
 *   closer: number[] }} View `closer` when its last close-ups were taken
 */
/** @typedef {{ invocationId: string, caller: string, turn?: string } | undefined} Invocation */

/** @param {() => Promise<import("./pictures.js").Rect>} main the main display's area */
export function createViews(main) {
  /** @type {Map<string, View>} */
  const views = new Map();
  /** The last view of each caller. @type {Map<string, View>} */
  const latest = new Map();
  let numbered = 0;
  const next = () => {
    numbered += 1;
    return numbered;
  };

  /** What the asker of `invocation` was shown. @param {Invocation} invocation @returns {View} */
  return (invocation) => {
    const caller = invocation?.caller ?? "desk";
    const key = invocation?.turn ?? caller;
    let view = views.get(key);
    if (!view) {
      const before = latest.get(caller);
      view = {
        pictures: createPictures(next, main, before?.pictures.kept()),
        seen: createSeen(before?.seen.state()),
        closer: [],
      };
      views.set(key, view);
      for (const old of views.keys()) if (views.size > KEPT) views.delete(old);
    }
    latest.set(caller, view);
    return view;
  };
}

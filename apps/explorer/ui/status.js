// The status line (role=status): what the person's last action did, or the kit's panel of why it
// failed. It says one thing until the person acts again (a command, a selection that moves), so it
// never speaks of another file. A folder's listing failure goes once that folder lists; a change on
// disk that lists a folder again leaves every other message alone.

import { statusOf } from "./words.js";

/** @param {(said: import("@endue-ai/ui").Status) => void} show */
export function statusLine(show) {
  /** @type {string | Error} what the line says: a text, or a Note worded in the desk's language */
  let said = "";
  /** @type {{ folder: string, retry(): void } | undefined} the folder whose listing failure it says */
  let failed;
  const draw = () => {
    const status = statusOf(said);
    if (typeof status === "string") return show(status);
    show({ ...status, ...(failed && { retry: failed.retry }), dismiss: () => set("") });
  };
  const set = (/** @type {string | Error} */ text, /** @type {typeof failed} */ of = undefined) => {
    failed = of;
    if (text === said) return;
    said = text;
    draw();
  };
  return {
    /** What an action did, or why it failed. */
    say: (/** @type {string | Error} */ text) => set(text),
    /**
     * A folder did not list: said until it lists or the person acts again; `retry` lists it again.
     * @param {string} folder @param {Error} why @param {() => void} retry
     */
    failed: (folder, why, retry) => set(why, { folder, retry }),
    /** The language changed: say it again in the new one. */
    again: draw,
    /** A folder listed: its failure, when the line says it, goes. */
    listed: (/** @type {string} */ folder) => {
      if (failed?.folder === folder) set("");
    },
  };
}

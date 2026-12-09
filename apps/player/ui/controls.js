// The playlist and subtitle controls used by the view, keyboard and agent commands.

import { tenths } from "./time.js";
import { Coded, Said } from "./words.js";

/** @typedef {import("./player.js").Entry} Entry */

/**
 * @param {{
 *   playEntry: ReturnType<typeof import("./playing.js").createPlaying>["playEntry"],
 *   choose: ReturnType<typeof import("./playing.js").createPlaying>["choose"],
 *   refresh(entry: Entry): void,
 *   say(words: string | Said): void,
 * }} parts
 */
export function createPlayerControls({ playEntry, choose, refresh, say }) {
  const setOffset = (
    /** @type {NonNullable<Entry["subs"]>} */ subs,
    /** @type {number} */ value,
  ) => {
    subs.offset = value;
    say(
      value === 0
        ? new Said("subs.inTime")
        : new Said(value > 0 ? "subs.later" : "subs.earlier", {
            seconds: tenths(Math.abs(value)),
          }),
    );
  };
  return {
    async entry(/** @type {Entry} */ entry, /** @type {unknown} */ to) {
      const list = entry.playlist;
      if (!list) throw new Coded("The current file has no playlist.", "error.noPlaylist");
      const end = list.entries.length - 1;
      let from;
      let step;
      switch (to) {
        case "next":
          [from, step] = [list.index + 1, 1];
          break;
        case "previous":
          [from, step] = [list.index - 1, -1];
          break;
        case "first":
          [from, step] = [0, 1];
          break;
        case "last":
          [from, step] = [end, -1];
          break;
        default: {
          if (typeof to !== "number" || !Number.isSafeInteger(to) || to < 1 || to > end + 1)
            throw new Coded(
              "Choose a listed one-based playlist entry or a direction.",
              "error.entryChoice",
            );
          const row = list.entries[to - 1];
          if (!row?.path || row.remote || list.states[to - 1])
            throw new Coded("That playlist entry is unavailable.", "error.entryGone");
          if (list.index === to - 1 && entry.item?.path === row.path) return;
          [from, step] = [to - 1, 0];
        }
      }
      const failure = await playEntry(entry, from, step);
      refresh(entry);
      if (failure !== null) {
        throw (
          failure ||
          (step === 1
            ? new Coded("That was the last entry.", "error.lastEntry")
            : step
              ? new Coded("This is the first entry.", "error.firstEntry")
              : new Coded("That playlist entry is unavailable.", "error.entryGone"))
        );
      }
    },
    async subtitle(
      /** @type {Entry} */ entry,
      /** @type {unknown} */ track,
      /** @type {unknown} */ offset = undefined,
    ) {
      const subs = entry.subs;
      if (!subs) throw new Coded("The current item has no subtitle tracks.", "error.noSubtitles");
      if (offset !== undefined && (typeof offset !== "number" || !Number.isFinite(offset)))
        throw new Coded("Give a finite subtitle offset in seconds.", "error.offset");
      const id =
        track === "off" ? "" : track === "on" ? subs.selected || subs.options[0]?.id : track;
      if (id !== "" && !subs.options.some((option) => option.id === id))
        throw new Coded("Choose an available subtitle track, on or off.", "error.track");
      await choose(entry, /** @type {string} */ (id));
      if (typeof offset === "number") setOffset(subs, offset);
      refresh(entry);
    },
    offset(/** @type {Entry} */ entry, /** @type {number} */ delta) {
      if (entry.subs) setOffset(entry.subs, Math.round((entry.subs.offset + delta) * 10) / 10);
    },
  };
}

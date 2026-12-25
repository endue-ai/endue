// What Sheets' answers to Eris and agents showed (ADR 0760): the cells they read or wrote, where
// they lie on screen while their sheet is the one shown, and one line in the desk's language. A
// read of another file or sheet has its line and no place; asking never moves the grid.
import { answerWith, focusOfBoxes } from "@endue-ai/app-sdk";

/**
 * @typedef {import("./agent.js").Range} Range
 * @typedef {{ x: number, y: number, width: number, height: number }} Box
 * @typedef {(sheet: number, range: Range) => Box | undefined} Cells
 */

/** @param {{ cells?: Cells, t: import("./say.js").T }} deps */
export function shownBy({ cells, t }) {
  /** @param {"read" | "write"} kind @param {number | undefined} sheet @param {Range} range */
  const at = (kind, sheet, range) =>
    sheet === undefined ? undefined : focusOfBoxes([cells?.(sheet, range)], kind);
  return {
    /**
     * endue.sheets.read: the cells it read, on the sheet on screen.
     * @template A @param {A} answer @param {number | undefined} sheet @param {Range | null} range
     * @param {string | null} named
     */
    read: (answer, sheet, range, named) =>
      range && named
        ? answerWith(answer, {
            focus: at("read", sheet, range),
            gist: t("gist.read", { range: named }),
          })
        : answer,
    /**
     * endue.sheets.select, find and edit: the cells it went to or wrote.
     * @template A @param {A} answer @param {"selected" | "found" | "changed"} what
     * @param {number} sheet @param {Range} range @param {string} named
     */
    went: (answer, what, sheet, range, named) =>
      answerWith(answer, {
        focus: at(what === "changed" ? "write" : "read", sheet, range),
        gist: t(`gist.${what}`, { range: named }),
      }),
    /** endue.sheets.find with nothing found. @template A @param {A} answer */
    none: (answer) => answerWith(answer, { gist: t("gist.notFound") }),
  };
}

// What Notes' answers to Eris and agents showed (ADR 0760): the shelf rows of the notes they read
// or wrote and the editor while it holds one of them, only where they show, and one line in the
// desk's language. `pageMarks` measures the page; `shownBy` puts both beside an answer.
import { answerWith, focusOn, gistOf, joinFocus } from "@endue-ai/app-sdk";
import { nameOf } from "./paths.js";

/**
 * @typedef {import("@endue-ai/bridge").CmdFocus} CmdFocus
 * @typedef {(kind: "read" | "write", paths: string[]) => CmdFocus | undefined} Marks
 */

/**
 * Where notes lie on the page: their rows on the shelf, cut where it scrolls, and the editor when
 * the note it holds is one of them.
 * @param {Document} doc @param {() => string | null} onScreen the path of the note in the editor
 * @returns {Marks}
 */
export const pageMarks = (doc, onScreen) => (kind, paths) => {
  const list = doc.getElementById("shelf-list");
  const rows = [...(list?.querySelectorAll("[data-path]") ?? [])].filter((row) =>
    paths.includes(/** @type {HTMLElement} */ (row).dataset.path ?? ""),
  );
  const open = onScreen();
  // The component shows the text; the field stands in for it until it has loaded.
  const text = doc.querySelector(".note-viewport") ?? doc.getElementById("note-text");
  const editor = open !== null && paths.includes(open) ? text : null;
  return joinFocus(focusOn(rows, kind, { within: list }), focusOn([editor], kind));
};

/**
 * @param {{ marks?: Marks, t: import("@endue-ai/app-sdk").AppMessages["t"] }} deps
 * @returns {Record<string, (answer: any) => unknown>} by command, its answer with what it showed
 */
export function shownBy({ marks, t }) {
  /** An answer about one note: its row and the editor holding it, and its line. */
  const one =
    (/** @type {"read" | "write"} */ kind, /** @type {string} */ gist) =>
    (/** @type {{ path: string }} */ answer) =>
      answerWith(answer, {
        focus: marks?.(kind, [answer.path]),
        gist: gistOf(t(gist, { name: nameOf(answer.path) })),
      });
  return {
    "endue.notes.list": (/** @type {{ notes: Array<{ path: string }> }} */ answer) => {
      const paths = answer.notes.map((note) => note.path);
      return answerWith(answer, {
        focus: marks?.("read", paths),
        gist: paths.length ? t("gist.listed", { count: paths.length }) : t("gist.noNotes"),
      });
    },
    "endue.notes.read": one("read", "gist.read"),
    "endue.notes.new": one("write", "gist.created"),
    "endue.notes.append": one("write", "gist.appended"),
    "endue.notes.replace": one("write", "gist.replaced"),
  };
}

// What the calendar's answers to Eris and agents showed (ADR 0760): the events on screen they read
// or wrote, as the view measures them, and one line in the desk's language. An event outside the
// span on screen has no place; asking never moves the calendar.
import { answerWith, gistOf } from "@endue-ai/app-sdk";

/**
 * @typedef {import("@endue-ai/bridge").CmdFocus} CmdFocus
 * @typedef {(kind: "read" | "write", ids: string[]) => CmdFocus | undefined} Where
 * @typedef {{ id: string, title?: string }} Event
 */

/**
 * The answer of agent command `id`, with what it showed when it is one of the reads or writes.
 * @param {{ where: Where, t: import("./words.js").Say }} deps
 */
export function shownBy({ where, t }) {
  /** A write's event and line; a change the system calendar only queued has no event yet. */
  const wrote = (/** @type {string} */ key, /** @type {Event | undefined} */ item) =>
    item && {
      focus: where("write", [item.id]),
      gist: gistOf(t(key, { title: item.title || t("field.untitled") })),
    };
  /** @type {Record<string, (answer: any) => import("@endue-ai/app-sdk").AnswerShown | undefined>} */
  const shows = {
    "endue.calendar.events": (/** @type {{ items: Event[] }} */ { items }) => ({
      focus: where(
        "read",
        items.map((item) => item.id),
      ),
      gist: items.length ? t("gist.events", { count: items.length }) : t("gist.noEvents"),
    }),
    "endue.calendar.conflicts": (
      /** @type {{ conflicts: Array<{ a?: Event, b?: Event }> }} */ { conflicts },
    ) => ({
      focus: where(
        "read",
        conflicts.flatMap(({ a, b }) => [a?.id, b?.id].filter((id) => id !== undefined)),
      ),
      gist: conflicts.length
        ? t("gist.conflicts", { count: conflicts.length })
        : t("gist.noConflicts"),
    }),
    "endue.calendar.add": (/** @type {{ item?: Event }} */ { item }) => wrote("gist.added", item),
    "endue.calendar.update": (/** @type {{ item?: Event }} */ { item }) =>
      wrote("gist.changed", item),
    "endue.calendar.delete": (/** @type {{ deleted?: string }} */ { deleted }) =>
      deleted === undefined ? undefined : { gist: t("gist.deleted") },
  };
  return (/** @type {string} */ id, /** @type {unknown} */ answer) => {
    const shown = answer && typeof answer === "object" ? shows[id]?.(answer) : undefined;
    return shown ? answerWith(answer, shown) : answer;
  };
}

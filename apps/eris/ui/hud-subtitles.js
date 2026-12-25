// Live subtitles on Eris's HUD (ADR 0850): the call's or video's words in the desk's language, at
// most two lines, the newest last. The words heard while their translation comes are set apart
// (muted), a question carries its mark, one asked to the person a stronger one, and the person's own
// words are named as theirs, the other's in a call of two by their name. What two Erises say to
// each other comes the same way, each named (ADR 0963), and so does a call she makes for the person,
// her lines in her gold (ADR 0966). The desk hands them over in the HUD's view.

/**
 * @typedef {{ text: string, pending?: boolean, asked?: "question" | "you", mine?: boolean, hers?: boolean, who?: string }} SubtitleLine
 * @typedef {{ app: string, pid?: number, lines: SubtitleLine[] }} Subtitles
 * @typedef {(id: string, params?: Record<string, string | number>) => string} Say
 */

/**
 * Draw `subtitles` into `list`, or hide it when there are none.
 * @param {Document} doc
 * @param {HTMLElement} list
 * @param {Subtitles | undefined} subtitles
 * @param {Say} t
 */
export function drawSubtitles(doc, list, subtitles, t) {
  list.hidden = !subtitles;
  const app = subtitles?.app;
  list.setAttribute("aria-label", app ? t("hud.subtitlesOf", { app }) : t("hud.subtitles"));
  const span = (/** @type {string} */ name, /** @type {string} */ text) => {
    const el = doc.createElement("span");
    el.className = name;
    el.textContent = text;
    return el;
  };
  list.replaceChildren(
    ...(subtitles?.lines ?? []).map((line) => {
      const item = doc.createElement("li");
      const who = line.who ?? (line.mine ? t("hud.you") : undefined);
      if (line.mine) item.dataset.mine = "on";
      if (line.hers) item.dataset.hers = "on";
      if (who) item.append(span("who", who));
      if (line.pending) {
        item.dataset.pending = "on";
        item.title = t("hud.translating");
      }
      item.append(span("words", line.text));
      if (line.asked) {
        item.dataset.asked = line.asked;
        item.append(span("asked", t(line.asked === "you" ? "hud.askedYou" : "hud.asked")));
      }
      return item;
    }),
  );
}

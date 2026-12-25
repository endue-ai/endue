/**
 * Eris's briefing card (ADR 0626): what she says, on one of the page's overlays at the top centre
 * of the desk, so a glance finds it again: a title with the date and a row per part with its
 * sentence and up to three entries. It holds no buttons (what she offers is answered in words),
 * takes no pointer, and goes away with Escape, the person's next press anywhere, or after three
 * minutes. Screen readers hear it as a status.
 */
import { h } from "../shell/dom";
import { underSeat } from "../shell/under-seat";
import type { Briefing } from "./types";
import "./briefing.css";

export const BRIEFING_CARD = "eris-briefing";
/** How long the card stays by itself. */
export const CARD_MS = 3 * 60_000;

export interface Card {
  show(briefing: Briefing): void;
  hide(): void;
  dispose(): void;
}

export function mountCard(root: HTMLElement, doc: Document | undefined): Card {
  const title = h("p", { class: "pop-title eris-briefing-title" });
  const rows = h("ul", { class: "eris-briefing-rows" });
  const el = h(
    "section",
    { class: `popover ${BRIEFING_CARD}`, role: "status", "aria-live": "polite", hidden: true },
    title,
    rows,
  );
  root.append(el);
  const offSeat = underSeat(el, "briefing");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hide = () => {
    clearTimeout(timer);
    el.hidden = true;
  };
  const key = (event: KeyboardEvent) => {
    if (event.key === "Escape" && !el.hidden) hide();
  };
  const press = () => {
    if (!el.hidden) hide();
  };
  doc?.addEventListener("keydown", key);
  doc?.addEventListener("pointerdown", press);
  return {
    show: (briefing) => {
      title.textContent = briefing.title;
      el.setAttribute("aria-label", briefing.title);
      rows.replaceChildren(
        ...briefing.rows.map((row) =>
          h(
            "li",
            { class: "eris-briefing-row", "data-part": row.part },
            h("span", { class: "eris-briefing-label" }, row.label),
            h("p", { class: "eris-briefing-line" }, row.line),
            row.entries.length > 0
              ? h(
                  "ul",
                  { class: "eris-briefing-entries" },
                  row.entries.map((entry) => h("li", { class: "eris-briefing-entry" }, entry)),
                )
              : null,
          ),
        ),
      );
      el.hidden = false;
      clearTimeout(timer);
      timer = setTimeout(hide, CARD_MS);
    },
    hide,
    dispose: () => {
      hide();
      doc?.removeEventListener("keydown", key);
      doc?.removeEventListener("pointerdown", press);
      offSeat();
      el.remove();
    },
  };
}

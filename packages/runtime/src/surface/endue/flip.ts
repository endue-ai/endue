/**
 * The card that turns over (ADR 0129): its front and its back (Studio) share one place, and Studio
 * turns it around its vertical axis. The face away from the person is inert and hidden from
 * assistive technology, so the keyboard and a screen reader meet one face at a time; after a turn
 * the focus moves to the face now in front. With reduced motion the turn is instant (the motion
 * tokens are zero).
 */
import { type Child, h, render } from "../../shell/dom";

export interface FlipFaces {
  /** The view the card belongs to (`endue-agent:<id>`), named on the element for tests. */
  view: string;
  flipped: boolean;
  /** Whether the card turned since the last draw: only then does the focus move. */
  turned: boolean;
  frontLabel: string;
  backLabel: string;
  front: Child[];
  back: Child[];
  /** The face's accent: a #rrggbb colour, already checked. */
  colour?: string;
}

/** Keep the rotor connected so CSS can transition between the two faces. */
export function mountedCard(view: string) {
  const front = h("section", { class: "endue-face endue-front", "data-face": "front" });
  const back = h("section", { class: "endue-face endue-back", "data-face": "back" });
  const card = h(
    "div",
    { class: "endue-flip", "data-flip": view },
    h("div", { class: "endue-flip-inner" }, front, back),
  );
  return {
    el: card,
    update(faces: Omit<FlipFaces, "view">) {
      card.classList.toggle("is-flipped", faces.flipped);
      if (faces.colour) card.style.setProperty("--endue-accent", faces.colour);
      else card.style.removeProperty("--endue-accent");
      for (const [face, away, label, children] of [
        [front, faces.flipped, faces.frontLabel, faces.front],
        [back, !faces.flipped, faces.backLabel, faces.back],
      ] as const) {
        face.inert = away;
        face.toggleAttribute("inert", away);
        if (away) face.setAttribute("aria-hidden", "true");
        else face.removeAttribute("aria-hidden");
        face.setAttribute("aria-label", label);
        render(face, () => children);
      }
      if (faces.turned)
        queueMicrotask(() => {
          const active = faces.flipped ? back : front;
          if (card.isConnected && !active.inert)
            active.querySelector<HTMLElement>("[data-flip-focus]")?.focus({ preventScroll: true });
        });
    },
  };
}

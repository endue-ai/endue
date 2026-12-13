/**
 * The message itself on a thread between Eris and an agent at work with her (`moon-flow.ts`): a
 * small speech badge that flies out along the thread when she hands the agent its task, in her
 * gold, and back along it when the agent answers, in the star's colour, then sinks into the face
 * or into her. It rides the same arc as the thread (`errand-thread.ts`). Reduced motion shows none:
 * the thread's marks still say which way the talk goes.
 */
import { cubicBezier } from "../ease";
import { h } from "../shell/dom";
import { icon } from "../shell/icons";
import { arc, type Point } from "./errand-thread";
import { LAND_MS, type Leg, TRAVEL_MS } from "./moon-flow";

const ease = cubicBezier(0.45, 0, 0.2, 1);

/** Where the message is `ms` into `leg` on the thread from her (`from`) to the agent (`to`). */
export function messageAt(
  from: Point,
  to: Point,
  leg: Leg,
  ms: number,
  bend: number,
): { at: Point; opacity: number } | null {
  if (leg === "there" || ms < 0 || ms >= TRAVEL_MS + LAND_MS) return null;
  const t = ease(Math.min(1, ms / TRAVEL_MS));
  const at = leg === "out" ? arc(from, to, t, bend) : arc(to, from, t, bend);
  const opacity = ms <= TRAVEL_MS ? 1 : 1 - (ms - TRAVEL_MS) / LAND_MS;
  return { at, opacity };
}

/** The messages in flight on `body`, one per agent at most. */
export class Messages {
  #body: HTMLElement;
  #shown = new Map<string, HTMLElement>();

  constructor(body: HTMLElement) {
    this.#body = body;
  }

  /** Show agent `id`'s message where `leg` has it `ms` in, or none once it has landed. */
  carry(id: string, from: Point, to: Point, leg: Leg, ms: number, bend: number, reduced: boolean) {
    const where = reduced ? null : messageAt(from, to, leg, ms, bend);
    let el = this.#shown.get(id);
    if (!where) {
      el?.remove();
      this.#shown.delete(id);
      return;
    }
    if (!el) {
      el = h("span", { class: "eris-moon-message", "aria-hidden": "true" }, icon("chat", 9));
      // Over her body, the threads and the faces beside her (`scene.ts`).
      el.style.zIndex = "140";
      this.#body.append(el);
      this.#shown.set(id, el);
    }
    if (el.dataset.leg !== leg) el.dataset.leg = leg;
    el.style.transform = `translate(${where.at.x.toFixed(1)}px, ${where.at.y.toFixed(1)}px) translate(-50%, -50%)`;
    el.style.opacity = where.opacity.toFixed(3);
  }

  /** Keep only the messages of `ids`. */
  keep(ids: ReadonlySet<string>) {
    for (const [id, el] of this.#shown) {
      if (ids.has(id)) continue;
      el.remove();
      this.#shown.delete(id);
    }
  }
}

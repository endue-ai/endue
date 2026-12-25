/**
 * Who works with Eris (fleet.ts), on a card beside her while the pointer is on her or the keyboard's
 * focus is: a row per sub-agent with its face, its name, what it was asked and how long it has run.
 * It follows the work while it shows and goes with the last of it. The card is one of the page's
 * overlays (`popover`), so the compositor draws it above every window; it takes neither the focus
 * nor the pointer, Escape puts it away, and she is described by it while it shows.
 */
import type { Language } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { attr, h, listen } from "../shell/dom";
import type { DeskState } from "../shell/state";
import { erisText } from "./copy";
import { BODY } from "./draw";
import { faceOf } from "./faces";
import { type SubAgent, subAgents } from "./fleet";

export const FLEET_CARD = "eris-fleet";
const WIDTH = 288;
/** Kept this far inside the desk, and this far from her. */
const MARGIN = 8;
const GAP = 8;
/** A task is one line: this many characters at most, then the card's ellipsis. */
const TASK_CHARS = 160;
/** The rows it shows at most, those at work first; a line says how many more there are. */
const ROWS = 6;
const MINUTE = 60_000;

interface Point {
  x: number;
  y: number;
}
interface Size {
  width: number;
  height: number;
}

/** How long a sub-agent has run, in words: "3 minutes"; nothing when the desk does not know. */
export function ranFor(lang: Language, since: number | undefined, now: number): string {
  if (since === undefined) return "";
  const minutes = Math.floor(Math.max(0, now - since) / MINUTE);
  if (minutes < 1) return erisText(lang, "fleet.justNow");
  if (minutes < 60) return erisText(lang, "fleet.minutes", { count: minutes });
  return erisText(lang, "fleet.hours", { count: Math.floor(minutes / 60) });
}

/**
 * Where the card goes for her at `at` on a desk of `size`: right of her, else left of her where
 * there is more room, level with her orb, inside the desk.
 */
export function placeFleet(at: Point, size: Size, height: number) {
  const width = Math.max(0, Math.min(WIDTH, size.width - 2 * MARGIN));
  const right = at.x + BODY.width + GAP;
  const roomRight = size.width - MARGIN - right;
  const roomLeft = at.x - GAP - MARGIN;
  const side: "right" | "left" = roomRight >= width || roomRight >= roomLeft ? "right" : "left";
  const x = side === "right" ? right : at.x - GAP - width;
  const y = at.y + BODY.cy - height / 2;
  return {
    left: Math.round(Math.max(MARGIN, Math.min(x, size.width - MARGIN - width))),
    top: Math.round(Math.max(MARGIN, Math.min(y, size.height - MARGIN - height))),
    width,
    side,
  };
}

const oneLine = (text: string) => {
  const line = [...text.replace(/\s+/g, " ").trim()];
  return line.length > TASK_CHARS ? `${line.slice(0, TASK_CHARS).join("")}…` : line.join("");
};

/**
 * Mount the card in `root` for her element `eris`; `where` gives her place and the desk's size.
 * Returns what takes it away.
 */
export function mountFleetCard(
  root: HTMLElement,
  ctx: ShellCtx,
  eris: HTMLElement,
  where: () => { at: Point; size: Size },
): () => void {
  const title = h("p", { class: "pop-title eris-fleet-title" });
  const list = h("ul", { class: "eris-fleet-list" });
  const el = h(
    "div",
    { class: `popover ${FLEET_CARD}`, id: FLEET_CARD, role: "tooltip", hidden: true },
    title,
    list,
  );
  root.append(el);
  /** When each one at work was first seen, for a helper whose start the desk is not told. */
  const seen = new Map<string, number>();
  let pointer = false;
  let focus = false;
  let open = false;
  let cancel: (() => void) | undefined;

  const stamp = (subs: readonly SubAgent[]) => {
    const working = new Set(subs.filter((sub) => sub.state === "running").map((sub) => sub.id));
    for (const id of seen.keys()) if (!working.has(id)) seen.delete(id);
    const fresh = subs.filter((sub) => working.has(sub.id) && !seen.has(sub.id));
    const now = fresh.length ? ctx.wall() : 0;
    for (const sub of fresh) seen.set(sub.id, sub.since ?? now);
  };
  const row = (s: DeskState, sub: SubAgent, now: number) => {
    const { lang } = s;
    const time =
      sub.state === "queued"
        ? erisText(lang, "helpers.queued")
        : ranFor(lang, sub.since ?? seen.get(sub.id), now);
    return h(
      "li",
      { class: "eris-fleet-row", "data-sub": sub.id },
      faceOf(s, sub),
      h(
        "span",
        { class: "eris-fleet-who" },
        h("span", { class: "eris-fleet-name" }, sub.name),
        h("span", { class: "eris-fleet-task" }, oneLine(sub.task)),
      ),
      time ? h("span", { class: "eris-fleet-time" }, time) : null,
    );
  };
  const draw = () => {
    cancel?.();
    cancel = undefined;
    const s = ctx.store.get();
    const subs = subAgents(s);
    stamp(subs);
    open = (pointer || focus) && subs.length > 0;
    attr(el, "hidden", open ? null : "");
    attr(eris, "aria-describedby", open ? FLEET_CARD : null);
    if (!open) {
      list.replaceChildren();
      return;
    }
    const now = ctx.wall();
    title.textContent = erisText(s.lang, "fleet.title", { count: subs.length });
    const shown = [...subs].sort(
      (a, b) => Number(a.state === "queued") - Number(b.state === "queued"),
    );
    const more = shown.length - ROWS;
    const rows: Node[] = shown.slice(0, ROWS).map((sub) => row(s, sub, now));
    if (more > 0)
      rows.push(
        h("li", { class: "eris-fleet-more" }, erisText(s.lang, "fleet.more", { count: more })),
      );
    list.replaceChildren(...rows);
    const { at, size } = where();
    const p = placeFleet(at, size, el.offsetHeight);
    el.style.left = `${p.left}px`;
    el.style.top = `${p.top}px`;
    el.style.width = `${p.width}px`;
    el.dataset.side = p.side;
    // Its times say whole minutes: it is drawn again as the next of them turns over.
    const starts = subs.map((sub) => sub.since ?? seen.get(sub.id) ?? now);
    const next = Math.min(...starts.map((start) => MINUTE - (Math.max(0, now - start) % MINUTE)));
    cancel = ctx.ticker.after(Math.max(1000, next), draw);
  };
  const visible = () => {
    try {
      return eris.matches(":focus-visible");
    } catch {
      return true;
    }
  };
  const offs = [
    // The work as it goes, and her place, while it shows; who is at work, always (for its start).
    ctx.store.watch(
      (s) => (open ? [subAgents(s), s.lang, where()] : subAgents(s).map((a) => [a.id, a.state])),
      draw,
    ),
    listen(eris, "pointerenter", () => {
      pointer = true;
      draw();
    }),
    listen(eris, "pointerleave", () => {
      pointer = false;
      draw();
    }),
    // A press is a drag or a word to her: the card steps aside until the pointer comes back.
    listen(eris, "pointerdown", () => {
      pointer = false;
      draw();
    }),
    listen(eris, "focus", () => {
      focus = visible();
      draw();
    }),
    listen(eris, "blur", () => {
      focus = false;
      draw();
    }),
    listen(window, "resize", () => {
      if (open) draw();
    }),
    listen(eris, "keydown", (event) => {
      if ((event as KeyboardEvent).key !== "Escape" || !open) return;
      pointer = false;
      focus = false;
      draw();
    }),
  ];
  return () => {
    cancel?.();
    for (const off of offs) off();
    attr(eris, "aria-describedby", null);
    el.remove();
  };
}

/**
 * The right rail: live tiles (ADR 0710). Each tile shows one value and one word under it: the time
 * and the next event; a timer and the work in progress while there are any; the notifications, the
 * sound, the battery or Wi-Fi, and listening; then Arrange windows. A tile's border fills as far as
 * its amount (the sound's level, the charge, a timer's time left, the work done), and it takes a
 * colour only when it needs the person (`rail-tiles.ts`). Nothing moves on its own: a value changes
 * in place. A press opens the tile's card beside it (`rail-cards.ts`), except the notifications,
 * which open the notification centre, and listening, which stops what listens or starts Hey Eris
 * (`mic.ts`, ADR 0245); the wheel on the sound tile turns the volume. With each thing in one place
 * on the edges (ADR 0816), the work tile holds Eris's work and Fleet's too, and always shows.
 * Arrange's actions show as soon as the pointer is on it (ADR 0220), stay while the pointer is on
 * them, and go once it has left both; a press keeps them open, as the other cards are.
 */
import type { BridgeClient } from "@endue-ai/bridge";
import { arrangeText } from "../arrange/copy";
import { arrangeIcon } from "../arrange/icons";
import { arrangeWatch } from "../arrange/menu";
import { toggleListening } from "../eris/hey";
import { runGesture } from "../gesture";
import { isOpen } from "../system/agents";
import { layoutOf } from "./actions";
import { mountBarTip, withTip } from "./bar-tip";
import type { ShellCtx } from "./context";
import { h, listen, render } from "./dom";
import { EDGES, oneEdge } from "./edges";
import { icon } from "./icons";
import { micLabel, stopEveryCapture, watchMic } from "./mic";
import { withName } from "./names";
import { cardOf } from "./rail-cards";
import { watchRail } from "./rail-sources";
import { GROUP_STARTS, type Tile, tilesOf } from "./rail-tiles";
import type { RailId } from "./state";
import { herWork } from "./task-detail";

/** How long the pointer may be off both the Arrange button and its actions before they go: the
 * time to cross the gap between the rail and its popover, where the pointer is over a window. */
const LEAVE_MS = 350;
/** How long the wheel rests before the volume it turned to is sent. */
const WHEEL_MS = 120;
/** How much one notch of the wheel turns the volume. */
const WHEEL_STEP = 5;
const SVG = "http://www.w3.org/2000/svg";

/** The tile's border as far as `amount`, from the top's middle, clockwise (`pathLength` 100). */
function amountRing(amount: number): SVGSVGElement {
  // icon: own: a ring around the tile, drawn to its amount.
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "rail-amount");
  svg.setAttribute("viewBox", "0 0 44 44");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  const shape = (cls: string, dash?: number) => {
    const rect = document.createElementNS(SVG, "rect");
    for (const [name, value] of Object.entries({
      class: cls,
      x: "1",
      y: "1",
      width: "42",
      height: "42",
      rx: "9",
    }))
      rect.setAttribute(name, value);
    if (dash !== undefined) {
      rect.setAttribute("pathLength", "100");
      rect.setAttribute("stroke-dasharray", `${dash} ${100 - dash}`);
      // The rect's path starts after its top-left corner: 12 of its 152.5 lie before the middle.
      rect.setAttribute("stroke-dashoffset", "-7.87");
    }
    return rect;
  };
  const filled = Math.round(Math.min(1, Math.max(0, amount)) * 1000) / 10;
  svg.append(
    shape("rail-amount-track"),
    ...(filled > 0 ? [shape("rail-amount-fill", filled)] : []),
  );
  return svg;
}

/** What a tile holds: its border, its value or glyph, its word. */
const tileFace = (tile: Tile) => [
  tile.amount !== undefined ? amountRing(tile.amount) : null,
  tile.glyph
    ? h("span", { class: "rail-value is-glyph" }, icon(tile.glyph, 18))
    : h("span", { class: "rail-value" }, tile.value),
  h("span", { class: "rail-word" }, tile.word),
];

/** The tiles a press opens a card for (the rest act at once). */
const CARDED: readonly RailId[] = ["clock", "timer", "progress", "sound", "power", "arrange"];

export function mountRail(
  root: HTMLElement,
  ctx: ShellCtx,
  core?: Pick<BridgeClient, "call">,
): () => void {
  const el = h("aside", { class: "rail float-bar", "aria-label": "Status" });
  root.append(el);
  const tip = mountBarTip(root, el, { id: "rail-tooltip", edge: "right", controls: "[data-rail]" });
  const pop = h("div", { class: "rail-popover-slot" });
  root.append(pop);
  const mic = watchMic(ctx, () => draw());
  const sources = watchRail(ctx, core, () => draw());
  /** The Arrange actions show because the pointer is on them: they go when it has left. */
  let hovered = false;
  let onArrange = false;
  let leaving: number | undefined;
  const stay = () => {
    window.clearTimeout(leaving);
    leaving = undefined;
  };
  /** The pointer came onto the Arrange button: its actions show, unless something else is open. */
  const hover = () => {
    stay();
    // A redraw can put a new button under the same stationary pointer.
    if (onArrange) return;
    onArrange = true;
    if (ctx.store.get().popover !== null) return;
    hovered = true;
    ctx.store.set({ popover: "arrange" });
  };
  /** The pointer left the button or the actions: they go unless it comes back within `LEAVE_MS`. */
  const leave = () => {
    onArrange = false;
    if (!hovered || leaving !== undefined) return;
    leaving = window.setTimeout(() => {
      leaving = undefined;
      if (hovered && ctx.store.get().popover === "arrange") ctx.store.set({ popover: null });
      hovered = false;
    }, LEAVE_MS);
  };

  /** The wheel on the sound tile: notches add up, and the sum goes once the wheel rests. */
  let turned = 0;
  let turning: ReturnType<typeof setTimeout> | undefined;
  const wheel = (event: WheelEvent) => {
    const system = sources.facts().system;
    if (!system || event.deltaY === 0) return;
    event.preventDefault();
    const step = event.deltaY < 0 ? WHEEL_STEP : -WHEEL_STEP;
    turned += step;
    sources.guess({ volume: Math.max(0, Math.min(100, system.volume + step)), muted: false });
    clearTimeout(turning);
    turning = setTimeout(() => {
      const change = turned;
      turned = 0;
      void runGesture(ctx.runtime, "endue.system.volume", { change }).then(() => sources.refresh());
    }, WHEEL_MS);
  };

  const press = (tile: Tile | "arrange") => {
    const s = ctx.store.get();
    const id = tile === "arrange" ? "arrange" : tile.id;
    if (id === "listen") {
      const captures = mic.captures();
      return void (captures.length > 0 ? stopEveryCapture(ctx, captures) : toggleListening(ctx));
    }
    if (id === "notify") {
      ctx.store.set({ popover: null });
      return void runGesture(ctx.runtime, "desk.notify.history");
    }
    // A press on Arrange while its actions show under the pointer keeps them.
    if (id === "arrange" && hovered && s.popover === "arrange") {
      hovered = false;
      return stay();
    }
    hovered = false;
    if (CARDED.includes(id)) ctx.store.set({ popover: s.popover === id ? null : id });
  };

  const draw = () => {
    const s = ctx.store.get();
    const visible = layoutOf(s).rail.visible;
    el.hidden = !visible;
    pop.hidden = !visible;
    const captures = mic.captures();
    // With each thing in one place, the work tile holds hers and Fleet's too (ADR 0816).
    const one = oneEdge(ctx.runtime.settings)
      ? { ...herWork(s.erisTasks, s.helpers), fleet: s.fleet.on ? s.fleet.total : 0 }
      : undefined;
    const tiles = tilesOf(
      {
        ...sources.facts(),
        tasks: s.tasks.filter(isOpen),
        runs: s.localRuns,
        captures,
        listening: s.listening,
        ...(one ? { one } : {}),
      },
      s.lang,
      ctx.tr,
      captures.length > 0 ? micLabel(ctx, captures) : "",
    );
    const arrangeLabel = arrangeText(s.lang, "strip");
    const button = (tile: Tile) => {
      const carded = CARDED.includes(tile.id);
      const b = h(
        "button",
        {
          class: `icon-button rail-button rail-tile${s.popover === tile.id ? " is-open" : ""}${tile.on ? " is-on" : ""}`,
          type: "button",
          "data-key": `rail-${tile.id}`,
          "data-rail": tile.id,
          "data-tone": tile.tone,
          "aria-label": tile.label,
          "aria-expanded": carded ? String(s.popover === tile.id) : undefined,
          "aria-pressed": tile.id === "listen" ? String(tile.on === true) : undefined,
          onClick: () => press(tile),
        },
        ...tileFace(tile),
      );
      if (tile.id === "sound") b.addEventListener("wheel", wheel, { passive: false });
      return withTip(b, () => (visible && s.popover !== tile.id ? [tile.label] : []));
    };
    const arrange = withTip(
      h(
        "button",
        {
          class: `icon-button rail-button${s.popover === "arrange" ? " is-open" : ""}`,
          type: "button",
          "data-key": "rail-arrange",
          "data-rail": "arrange",
          "aria-label": arrangeLabel,
          "aria-expanded": String(s.popover === "arrange"),
          onClick: () => press("arrange"),
        },
        arrangeIcon("tile", 20),
      ),
      () => (visible && s.popover !== "arrange" ? [arrangeLabel] : []),
    );
    const rule = () => h("div", { class: "bar-divider", role: "separator" });
    render(el, () => [
      ...tiles.map((tile) => [GROUP_STARTS.includes(tile.id) ? rule() : null, button(tile)]),
      rule(),
      withName(arrange, arrangeText(s.lang, "word")),
    ]);
    const open =
      s.popover && (s.popover === "arrange" || tiles.some((t) => t.id === s.popover))
        ? (s.popover as RailId)
        : null;
    if (s.popover !== "arrange") hovered = false;
    const body = open ? cardOf({ ctx, sources }, open, s) : [];
    const anchor = open ? el.querySelector<HTMLElement>(`[data-rail="${open}"]`) : null;
    const base = root.getBoundingClientRect().top;
    // Arrange's actions lie level with its bottom, so the pointer goes straight across; a card
    // starts level with its tile.
    const top = anchor
      ? (open === "arrange"
          ? anchor.getBoundingClientRect().bottom
          : anchor.getBoundingClientRect().top) - base
      : el.offsetTop;
    const label =
      open === "arrange" ? arrangeLabel : (tiles.find((t) => t.id === open)?.label ?? "");
    render(pop, () =>
      open && body.length > 0
        ? [
            h(
              "div",
              {
                class: `popover rail-popover${open === "arrange" ? " is-arrange" : ""}`,
                role: "dialog",
                "aria-label": label,
                "data-popover": open,
                style: { top: `${top}px` },
              },
              h(
                "div",
                { class: `pop-title${open === "arrange" ? "" : " rail-card-title"}` },
                label,
              ),
              ...body,
            ),
          ]
        : [],
    );
    // A card near the rail's bottom moves up so it stays inside the app.
    const card = pop.firstElementChild as HTMLElement | null;
    if (card && open !== "arrange") {
      const room = root.clientHeight - card.offsetHeight - 16;
      if (room > 0 && top > room) card.style.setProperty("top", `${room}px`);
    }
    tip.refresh();
  };
  draw();
  const target = (e: Event) =>
    (e.target as Element | null)?.closest<HTMLElement>("[data-rail]") ?? null;
  const offs = [
    ctx.store.watch(
      (s) => [
        s.tasks,
        s.localRuns,
        s.localAgents,
        s.agents,
        s.listening,
        s.popover,
        s.lang,
        layoutOf(s).rail,
        arrangeWatch(s),
        s.erisTasks,
        s.helpers,
        s.fleet,
      ],
      draw,
    ),
    // A test's desk may have no settings: the edges are then each in one place.
    ctx.runtime.settings?.onChange?.((keys) => keys.includes(EDGES) && draw()) ?? (() => {}),
    ctx.runtime.keymap.onChange(draw),
    // Boundary events from a redraw can briefly hit the rail at the same pointer position.
    listen(el, "pointermove", (e) => {
      if (target(e)?.dataset.rail === "arrange") hover();
      else leave();
    }),
    listen(el, "pointerleave", leave),
    listen(pop, "pointerenter", stay),
    listen(pop, "pointerleave", leave),
  ];
  return () => {
    stay();
    clearTimeout(turning);
    mic.dispose();
    sources.dispose();
    for (const off of offs) off();
    tip.dispose();
    el.remove();
    pop.remove();
  };
}

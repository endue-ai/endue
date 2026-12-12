/**
 * Sweep on the desk (ADR 0296, ADR 0565): a plain drag on the empty canvas draws an area and
 * selects the windows and the agents' floating profiles it touches; Cmd+drag (Ctrl+drag off the
 * Mac) draws one too, and the mode in force acts on it (`model.ts`). While a Cmd sweep runs, the
 * bar shows the four modes and 1–4 pick one; afterwards it shows what was selected, with its
 * commands and Ask Eris, and the chip of what the next line to Eris carries. The area and the
 * picked windows' rings are drawn above the windows and hear nothing (the compositor's part
 * `desk.sweep-marks`); a picked profile is marked on itself; the bar hears its own presses
 * (`desk.sweep`). Escape or a click on the empty canvas lets the selection go; a drag on what it
 * holds moves all of it (`group.ts`).
 */
import { MOVE, RESIZE } from "../arrange/frame";
import { putAway } from "../shell/agent-floats";
import type { ShellCtx } from "../shell/context";
import { type Child, h, listen, render } from "../shell/dom";
import { draggable } from "../shell/drag";
import { panOf } from "../shell/Pan";
import { type Distance, watchGroupMove } from "./group";
import {
  around,
  type Box,
  boxBetween,
  gridIn,
  SWEEP_LABELS,
  SWEEP_MODES,
  type SweepContext,
  type SweepMode,
  type SweepState,
  tooSmall,
  touched,
  windowLines,
} from "./model";
import { floatsSeen, onAWindow, stillPicked, windowsSeen } from "./picked";
import { type Seen, takeSnapshot } from "./snapshot";

export { windowsSeen } from "./picked";

const TALK = "desk.shell.talk";

/** Sweep's part of the store, changed. */
export function setSweep(ctx: Pick<ShellCtx, "store">, patch: Partial<SweepState>): void {
  ctx.store.set((s) => ({ sweep: { ...s.sweep, ...patch } }));
}

/** What Eris reads of the windows Select picked. */
export function selectionText(windows: readonly Seen[]): string {
  return `[The person selected these windows and speaks about them; window commands such as desk.windows.close take their ids.]\n${windowLines(windows)}`;
}

/** Arrange `windows` in `area` (CSS pixels from the desk's top left): a grid, through the window commands. */
export async function arrangeIn(ctx: Pick<ShellCtx, "runtime">, area: Box, ids: readonly string[]) {
  const cells = gridIn(area, ids.length);
  for (const [i, window] of ids.entries()) {
    const cell = cells[i];
    if (!cell) continue;
    await ctx.runtime.commands.run(MOVE, { window, x: cell.x, y: cell.y });
    await ctx.runtime.commands.run(RESIZE, { window, w: cell.w, h: cell.h });
  }
}

/** Hand `context` to Eris with the next line, and open the talk line for it. */
export async function askWith(ctx: Pick<ShellCtx, "store" | "runtime">, context: SweepContext) {
  setSweep(ctx, { context });
  await ctx.runtime.commands.run(TALK).catch(() => undefined);
}

const backgroundOf = (root: HTMLElement) =>
  getComputedStyle(root).backgroundColor || getComputedStyle(document.body).backgroundColor;

export function mountSweep(root: HTMLElement, ctx: ShellCtx): () => void {
  // In the page only while it shows something: a desk at rest has none of it.
  const layer = h("div", { class: "sweep-layer" });
  const area = h("div", { class: "sweep-mark sweep-area", hidden: true, "aria-hidden": "true" });
  const rings = h("div", { class: "sweep-rings", "aria-hidden": "true" });
  const bar = h("div", { class: "sweep-bar", role: "toolbar", "aria-label": "Sweep" });
  layer.append(area, rings, bar);

  /** A sweep under way: Cmd's, whose mode acts, or a plain drag's, which selects. */
  let sweeping: "mod" | "plain" | null = null;
  let from = { x: 0, y: 0 };
  /** How far the selection is moved while it moves as one. */
  let moved: Distance | undefined;
  const isMod = (e: PointerEvent | KeyboardEvent) =>
    ctx.platform === "mac" ? e.metaKey : e.ctrlKey;
  const plain = (e: PointerEvent | MouseEvent) =>
    !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey;
  const background = (target: EventTarget | null) =>
    target === root || (target instanceof Element && target.classList.contains("shell-glow"));
  const at = (e: MouseEvent) => {
    const r = root.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  /**
   * Whether `e` is on the empty desk: on the page's background, and where no window is. In the app
   * each window lies in a page of its own (ADR 0201), so this page holds nothing where a window is
   * drawn, and it hears a press on that window as one on its background (the compositor's
   * underlay): a drag on a title bar would sweep too.
   */
  const empty = (e: MouseEvent) => {
    if (!background(e.target)) return false;
    const { x, y } = at(e);
    return !onAWindow(root, ctx, x, y);
  };
  /** A sweep under way ends drawing nothing and picking nothing. */
  const stop = () => {
    sweeping = null;
    area.hidden = true;
    draw();
  };
  /** The window manager holds a window: it took the press for a move or a resize. */
  const windowHeld = () => ctx.store.get().wm.front.some((w) => ctx.held?.rect(w.id));
  const place = (el: HTMLElement, box: Box) => {
    el.style.left = `${box.x}px`;
    el.style.top = `${box.y}px`;
    el.style.width = `${box.w}px`;
    el.style.height = `${box.h}px`;
  };
  const mode = () => ctx.store.get().sweep.mode;
  const picked = (by?: Distance) => {
    const ids = new Set(ctx.store.get().sweep.selected);
    return windowsSeen(root, ctx, by).filter((w) => ids.has(w.id));
  };
  const clear = () => setSweep(ctx, { selected: [], floats: [] });
  const say = (text: string) => ctx.runtime.notify({ caller: "desk", title: text, level: "info" });
  const holding = () => {
    const { selected, floats } = ctx.store.get().sweep;
    return selected.length + floats.length > 0;
  };

  const act = async (box: Box, add: boolean, how: "mod" | "plain") => {
    const seen = touched(box, windowsSeen(root, ctx));
    switch (how === "plain" ? "select" : mode()) {
      case "pan":
        return;
      case "select": {
        const { selected, floats } = ctx.store.get().sweep;
        if (tooSmall(box)) return add ? undefined : clear();
        const profiles = touched(box, floatsSeen(root)).map((f) => f.id);
        return setSweep(ctx, {
          selected: [...new Set([...(add ? selected : []), ...seen.map((w) => w.id)])],
          floats: [...new Set([...(add ? floats : []), ...profiles])],
        });
      }
      case "arrange":
        if (tooSmall(box)) return;
        if (seen.length === 0) return say("No window is in that area to arrange.");
        return arrangeIn(
          ctx,
          box,
          seen.map((w) => w.id),
        );
      case "ask":
        if (tooSmall(box)) return;
        return askWith(ctx, await takeSnapshot(ctx.bridge, box, seen, backgroundOf(root)));
    }
  };

  const draw = () => {
    // What left the desktop in front, or was put away, leaves the selection.
    const left = stillPicked(ctx.store.get());
    if (left) return setSweep(ctx, left);
    const s = ctx.store.get().sweep;
    const count = s.selected.length + s.floats.length;
    // The picked windows' rings, where they are drawn now.
    render(rings, () =>
      picked(moved).map((w) => {
        const ring = h("div", { class: "sweep-mark sweep-ring" });
        place(ring, w.box);
        return ring;
      }),
    );
    const parts: Child[] = [];
    if (sweeping === "mod" || count > 0) {
      parts.push(
        h(
          "div",
          { class: "segmented", role: "radiogroup", "aria-label": "Sweep mode" },
          SWEEP_MODES.map((m, i) =>
            h(
              "button",
              {
                class: `segment${m === s.mode ? " is-selected" : ""}`,
                type: "button",
                role: "radio",
                "aria-checked": String(m === s.mode),
                title: `${SWEEP_LABELS[m]} (${i + 1})`,
                onClick: () => setSweep(ctx, { mode: m }),
              },
              SWEEP_LABELS[m],
            ),
          ),
        ),
      );
    }
    if (!sweeping && count > 0) parts.push(...selectionTools(count, s.selected.length > 0));
    if (s.context) parts.push(chip(s.context));
    bar.hidden = parts.length === 0;
    render(bar, () => parts);
    const showing = sweeping !== null || count > 0 || s.context !== null;
    if (showing && !layer.isConnected) root.append(layer);
    else if (!showing && layer.isConnected) layer.remove();
  };

  const each =
    (command: string, profiles = false) =>
    async () => {
      const { selected, floats } = ctx.store.get().sweep;
      for (const window of selected)
        await ctx.runtime.commands.run(command, { window }).catch(() => undefined);
      if (profiles) for (const view of floats) putAway(ctx, view);
      clear();
    };
  const tool = (label: string, run: () => unknown, danger = false) =>
    h(
      "button",
      { class: `btn${danger ? " btn-danger" : ""}`, type: "button", onClick: run },
      label,
    );
  const selectionTools = (count: number, windows: boolean): Child[] => [
    h("span", { class: "sweep-count" }, `${count} selected`),
    ...(windows ? windowTools() : []),
    tool("Put away", each("desk.windows.put-away", true)),
    ...(windows ? [tool("Close", each("desk.windows.close"), true)] : []),
    h(
      "button",
      {
        class: "icon-button",
        type: "button",
        "aria-label": "Clear the selection",
        onClick: clear,
      },
      "×",
    ),
  ];
  /** What only windows take: Arrange, Snapshot and Ask Eris. */
  const windowTools = (): Child[] => [
    tool("Arrange", () => {
      const seen = picked();
      const box = seen.length ? aroundSeen(seen) : undefined;
      if (box)
        void arrangeIn(
          ctx,
          box,
          seen.map((w) => w.id),
        );
    }),
    tool("Snapshot", async () => {
      const seen = picked();
      const box = aroundSeen(seen);
      if (box) await askWith(ctx, await takeSnapshot(ctx.bridge, box, seen, backgroundOf(root)));
    }),
    tool("Ask Eris", () => {
      const seen = picked();
      const label = `${seen.length} window${seen.length === 1 ? "" : "s"}`;
      void askWith(ctx, { label, text: selectionText(seen) });
    }),
  ];
  const chip = (context: SweepContext) =>
    h(
      "div",
      { class: "sweep-context" },
      context.image ? h("img", { class: "sweep-thumb", src: context.image, alt: "" }) : null,
      h("span", {}, `For Eris: ${context.label}`),
      h(
        "button",
        {
          class: "icon-button",
          type: "button",
          "aria-label": "Leave it out",
          onClick: () => setSweep(ctx, { context: null }),
        },
        "×",
      ),
    );

  const offs = [
    draggable(root, {
      accept: (e) => (isMod(e) || plain(e)) && empty(e),
      press: (e) => {
        if (!plain(e) && mode() === "pan")
          void ctx.wm.grab({ kind: "pan" }, { x: e.clientX, y: e.clientY });
      },
      start: (down) => {
        const how = plain(down) ? "plain" : "mod";
        if ((how === "mod" && mode() === "pan") || windowHeld()) return;
        sweeping = how;
        from = at(down);
        area.hidden = false;
        place(area, { ...from, w: 0, h: 0 });
        draw();
      },
      move: (_dx, _dy, e) => {
        if (!sweeping) return;
        const to = at(e);
        place(area, boxBetween(from.x, from.y, to.x, to.y));
      },
      end: (_dx, _dy, e) => {
        if (!sweeping) return;
        const to = at(e);
        const how = sweeping;
        sweeping = null;
        area.hidden = true;
        void act(boxBetween(from.x, from.y, to.x, to.y), e.shiftKey, how).finally(draw);
      },
      cancel: stop,
    }),
    // Whatever the page took for the empty desk, a window the window manager holds is no sweep's.
    ...(ctx.held
      ? [
          ctx.held.onChange(() => {
            if (sweeping && windowHeld()) stop();
          }),
        ]
      : []),
    // A plain click on the empty canvas lets the selection go; the click after a drag never comes.
    listen(root, "click", (e) => {
      if (plain(e) && empty(e) && holding()) clear();
    }),
    // 1–4 pick the mode while a Cmd sweep runs; Escape lets the selection go.
    listen(window, "keydown", (e) => {
      const n = Number(e.key);
      if (sweeping === "mod" && n >= 1 && n <= SWEEP_MODES.length) {
        e.preventDefault();
        setSweep(ctx, { mode: SWEEP_MODES[n - 1] as SweepMode });
      } else if (e.key === "Escape" && !sweeping && holding()) {
        clear();
      }
    }),
    // The rings go with the selection while it moves as one.
    watchGroupMove(ctx, {
      moved: (d) => {
        moved = d;
        draw();
      },
    }),
    ctx.store.watch((s) => [s.sweep, s.wm.windows, s.floats, panOf(s), s.zoom], draw),
  ];
  draw();
  return () => {
    for (const off of offs) off();
    layer.remove();
  };
}

/** The box around windows seen. */
const aroundSeen = (seen: readonly Seen[]) => around(seen.map((w) => w.box));

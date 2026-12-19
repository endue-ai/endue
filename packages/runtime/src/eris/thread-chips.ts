/**
 * The chips on Eris's threads (ADR 0760, ADR 0767). A place's latest line (`gist`) comes out of the
 * window and rides back along its thread as a chip, to stand at `CHIP_AT` of the way; a baton passing
 * from one agent to the next rides its own chip through her in place of the line (JN-03,
 * `thread-baton.ts`). A chip shows only where it lies over open desk, none while the screen is
 * shared (ADR 0632) and none while the person turned chips off (`threads-settings.ts`). A press on
 * a chip opens its step in the task panel (`thread-link.ts`). The canvas (`thread-canvas.ts`)
 * places them each frame it draws.
 */
import { cubicBezier } from "../ease";
import type { ShellCtx } from "../shell/context";
import { h } from "../shell/dom";
import type { Box } from "./errand-targets";
import { Relays, STAY_MS } from "./thread-baton";
import { CHIP_AT, type Way } from "./thread-draw";
import { pointOn } from "./thread-way";
import type { PlacedThread } from "./threads";

/** How far above its thread a chip sits. */
const CHIP_LIFT = 10;
/** How long a new line takes to ride back from the window's end to where it stands. */
export const RIDE_MS = 720;
const rideEase = cubicBezier(0.2, 0, 0.2, 1);

/**
 * A way a chip can ride: a thread to one end; `edge` names where it goes when that end lies off
 * the screen, and the way stops at the screen's edge (`thread-canvas.ts`).
 */
export type ChipWay = Way & { thread: PlacedThread; end?: string; edge?: string };

/**
 * Where a chip `width` by `height` sits on `way` at `t` of it (0 at her, 1 at its end): centred
 * above the thread's point there. A chip that rides along a thread moves `t`.
 */
export function chipBox(way: Way, t: number, width: number, height: number): Box {
  const at = pointOn(way, t);
  return { x: at.x - width / 2, y: at.y - CHIP_LIFT - height, w: width, h: height };
}

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export interface Chips {
  /**
   * Place the chips of `ways` at `now`, with no window in `boxes` under one; none unless `show`.
   * Whether one still rides.
   */
  place(
    ways: readonly ChipWay[],
    boxes: readonly Box[],
    now: number,
    reduced: boolean,
    show: boolean,
  ): boolean;
  dispose(): void;
}

/** The chips, in `layer`. */
export function mountChips(layer: HTMLElement, ctx: Pick<ShellCtx, "ticker">): Chips {
  const shown = new Map<string, HTMLElement>();
  /** When each chip's line came: it rides back along its thread from then. */
  const came = new Map<string, number>();
  /** The batons passing between agents (JN-03), and each one's chip, by its thread. */
  const relays = new Relays();
  const batons = new Map<string, HTMLElement>();
  let later: (() => void) | undefined;

  /**
   * Each chip's size as it last showed, with the line it had. A hidden chip lays out as nothing
   * (display: none): measured so it fit over any window, showed the next frame and hid the one
   * after, blinking every frame.
   */
  const sizes = new WeakMap<HTMLElement, { line: string; w: number; h: number }>();
  const sizeOf = (chip: HTMLElement) => {
    const line = chip.textContent ?? "";
    const known = sizes.get(chip);
    if (chip.hidden && known?.line === line) return known;
    // A new line is measured shown; `put` hides it again before any frame is drawn.
    chip.hidden = false;
    const size = { line, w: chip.offsetWidth, h: chip.offsetHeight };
    sizes.set(chip, size);
    return size;
  };

  /** Put `chip` at `t` of `way`, hidden where it would lie over a window. */
  const put = (chip: HTMLElement, way: Way, t: number, boxes: readonly Box[]) => {
    const size = sizeOf(chip);
    const box = chipBox(way, t, size.w, size.h);
    chip.hidden = boxes.some((b) => overlaps(box, b));
    chip.style.transform = `translate(${box.x.toFixed(1)}px, ${box.y.toFixed(1)}px)`;
  };

  /** Place `way`'s line chip; whether it is still riding back. */
  const lineChip = (way: ChipWay, boxes: readonly Box[], now: number, reduced: boolean) => {
    const { thread } = way;
    let chip = shown.get(thread.id);
    if (!chip) {
      chip = h("span", { class: "eris-thread-chip" });
      layer.append(chip);
      shown.set(thread.id, chip);
    }
    chip.dataset.thread = thread.id;
    chip.dataset.colour = thread.colour;
    if (chip.textContent !== thread.gist) {
      chip.textContent = thread.gist ?? "";
      came.set(thread.id, now);
    }
    const rode = reduced ? 1 : Math.min(1, (now - (came.get(thread.id) ?? now)) / RIDE_MS);
    put(chip, way, 1 - (1 - CHIP_AT) * rideEase(rode), boxes);
    return rode < 1;
  };

  /** The chips at the screen's edge that say where a way to something off it goes, by thread. */
  const edges = new Map<string, HTMLElement>();
  const edgeChips = (ways: readonly ChipWay[]) => {
    const kept = new Set<string>();
    const width = layer.parentElement?.clientWidth ?? 0;
    const height = layer.parentElement?.clientHeight ?? 0;
    for (const way of ways) {
      const { thread } = way;
      if (!way.edge || !way.end || thread.phase === "back" || thread.phase === "pulled") continue;
      const key = `${thread.id}>${way.end}`;
      kept.add(key);
      let chip = edges.get(key);
      if (!chip) {
        chip = h("span", { class: "eris-thread-chip eris-thread-edge" });
        layer.append(chip);
        edges.set(key, chip);
      }
      Object.assign(chip.dataset, { thread: thread.id, window: way.end, colour: thread.colour });
      if (chip.textContent !== way.edge) chip.textContent = way.edge;
      const w = chip.offsetWidth;
      const ht = chip.offsetHeight;
      const x = Math.min(Math.max(4, way.to.x - w / 2), Math.max(4, width - w - 4));
      const y = Math.min(Math.max(4, way.to.y - ht / 2), Math.max(4, height - ht - 4));
      chip.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
    for (const [key, chip] of edges) {
      if (kept.has(key)) continue;
      chip.remove();
      edges.delete(key);
    }
  };

  return {
    place(ways, boxes, now, reduced, show) {
      let riding = false;
      // Where a way to something off the screen goes shows whether or not value chips do: it is
      // how the person finds it.
      edgeChips(ways);
      // A baton passing between agents goes in its own chip, in her colour, in place of the line.
      const passed = new Set<string>();
      for (const { way, spot } of relays.spots(ways, now, reduced)) {
        const { thread } = way;
        if (!show || !thread.relay) continue;
        passed.add(thread.id);
        const chip =
          batons.get(thread.id) ?? layer.appendChild(h("span", { class: "eris-thread-chip" }));
        batons.set(thread.id, chip);
        Object.assign(chip.dataset, { thread: thread.id, baton: thread.baton });
        chip.dataset.colour = thread.baton === "held" ? "amber" : "gold";
        if (chip.textContent !== thread.relay) chip.textContent = thread.relay;
        put(chip, way, spot.t, boxes);
        if (spot.moves) riding = true;
      }
      for (const [id, chip] of batons) {
        if (passed.has(id)) continue;
        chip.remove();
        batons.delete(id);
      }
      // With nothing running on frames, the frame after a baton's stay takes it away.
      if (reduced && passed.size && !later) {
        later = ctx.ticker.after(STAY_MS, () => {
          later = undefined;
          ctx.ticker.wake();
        });
      }
      // A chip for each thread with a line, at its first end.
      const chipped = new Set<string>();
      for (const way of ways) {
        const { thread } = way;
        if (!show || !thread.gist || chipped.has(thread.id) || passed.has(thread.id)) continue;
        if (thread.phase === "back" || thread.phase === "pulled" || thread.phase === "out")
          continue;
        chipped.add(thread.id);
        if (lineChip(way, boxes, now, reduced)) riding = true;
      }
      for (const [id, chip] of shown) {
        if (chipped.has(id)) continue;
        chip.remove();
        shown.delete(id);
        came.delete(id);
      }
      return riding;
    },
    dispose() {
      later?.();
      for (const chip of [...shown.values(), ...batons.values(), ...edges.values()]) chip.remove();
    },
  };
}

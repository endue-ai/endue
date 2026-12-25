/**
 * The way to an island glides (ADR 0804): the canvas of the desktop in front moves to a pan over
 * `GLIDE_MS`, slowing as it arrives, so the person sees where the island lies beside their own
 * work. The page steps it: one pan a frame through the window manager, the next only once the
 * last is in, each where the clock says the canvas is by then. A pan that is not the glide's own
 * (a wheel, a Shift + drag, a window brought into sight) ends it there: the hand has the canvas.
 * A newer glide ends an older one. With reduced motion, or nowhere to go, it is one pan.
 */
import { easeOutExpo } from "../ease";
import { edit } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { panOf } from "../shell/Pan";
import type { Offset } from "../wm/types";

/** How long the canvas takes to an island or back. */
export const GLIDE_MS = 320;

export type GlideCtx = Pick<ShellCtx, "store" | "wm" | "ticker" | "reduced">;

/** The glide each desk runs now, to end when another starts. */
const running = new WeakMap<object, { end(): void }>();

const same = (a: Offset, b: Offset) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;

/** Move the canvas to `to`; whether it arrived there (false: a hand or a newer glide took it). */
export async function glide(ctx: GlideCtx, to: Offset): Promise<boolean> {
  running.get(ctx.store)?.end();
  const from = panOf(ctx.store.get());
  if (ctx.reduced() || same(from, to)) {
    await edit(ctx, { op: "pan", to });
    return true;
  }
  let over = false;
  /** Where the glide put the canvas last, and the step on its way to the window manager. */
  let last = from;
  let sent: Promise<void> | undefined;
  const mine = {
    end() {
      over = true;
    },
  };
  running.set(ctx.store, mine);
  /** The hand has the canvas once it is not where the glide left it. */
  const taken = () => !same(panOf(ctx.store.get()), last);
  const step = (next: Offset): Promise<void> => {
    sent = edit(ctx, { op: "pan", to: next }).then(
      () => {
        last = next;
        sent = undefined;
      },
      () => {
        over = true;
        sent = undefined;
      },
    );
    return sent;
  };
  await ctx.ticker.animate(GLIDE_MS, easeOutExpo, (t) => {
    if (over || sent) return;
    if (taken()) {
      over = true;
      return;
    }
    const next = {
      x: Math.round(from.x + (to.x - from.x) * t),
      y: Math.round(from.y + (to.y - from.y) * t),
    };
    if (!same(next, last)) void step(next);
  });
  await sent;
  // The last frame may have found a step on its way: the canvas ends at `to` all the same.
  if (!over && !taken() && !same(last, to)) await step(to);
  if (running.get(ctx.store) === mine) running.delete(ctx.store);
  return !over && same(panOf(ctx.store.get()), to);
}

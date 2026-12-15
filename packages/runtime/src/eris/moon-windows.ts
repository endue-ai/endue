/**
 * Which of Eris's sub-agents at work are already on screen (`moon-flow.ts`): its floating profile
 * (`shell/agent-floats.ts`), else its window on the desktop in front. The thread between her and
 * such an agent goes there, to the point of the profile's ring or the window's border that faces
 * her, read again each frame so it follows them and the desk's pan. An agent on screen nowhere keeps
 * its face beside her. An agent her work's own thread goes to on the desk's thread canvas (ADR
 * 0766) has no moon: one thread to it, outside the windows.
 */
import { windowsOf } from "../shell/actions";
import { roundPoint } from "../shell/agent-links";
import { windowShowing } from "../shell/agent-ref";
import type { ShellCtx } from "../shell/context";
import type { DeskState } from "../shell/state";
import { BODY } from "./draw";
import { borderPoint, boxOf, windowBox } from "./errand-targets";
import type { Point } from "./errand-thread";
import { moonsOf } from "./faces";
import type { MoonFace } from "./scene";
import { type AgentEnd, agentEndIn } from "./thread-canvas";

/** Where the thread to the agent of `view` ends in `host`, if the agent is on screen. */
function endOf(
  ctx: Pick<ShellCtx, "store" | "pages" | "held">,
  host: HTMLElement,
  view: string,
  centre: Point,
  front: ReadonlySet<string>,
): Point | undefined {
  const float = [...host.ownerDocument.querySelectorAll<HTMLElement>(".agent-float")]
    .find((el) => el.dataset.view === view)
    ?.querySelector<HTMLElement>(".agent-float-anchor");
  if (float && float.getClientRects().length > 0)
    return roundPoint(boxOf(float, host, ctx.pages), centre);
  const id = windowShowing(ctx.store.get(), view);
  const box = id && front.has(id) ? windowBox(host, id, ctx) : undefined;
  return box ? borderPoint(box, centre) : undefined;
}

/**
 * `moons` but those whose agent a thread of `s`'s canvas reaches on screen: its window, or its
 * profile or bar row as `agent` finds them.
 */
export function offCanvas(
  s: Pick<DeskState, "erisThreads">,
  moons: readonly MoonFace[],
  agent?: AgentEnd,
): MoonFace[] {
  const drawn = new Set(
    s.erisThreads.flatMap((t) =>
      t.view && (t.windows.length || (t.on && agent?.(t.view, t.on))) ? [t.view] : [],
    ),
  );
  return moons.filter((m) => !m.view || !drawn.has(m.view));
}

/** Her moons now (`faces.ts`), but those whose agent a canvas thread reaches in `host`. */
export const moonsAtWork = (ctx: Pick<ShellCtx, "store" | "pages">, host: HTMLElement) =>
  offCanvas(ctx.store.get(), moonsOf(ctx.store.get()), agentEndIn(host, ctx));

/** `moons`, each that is on screen with where its thread ends, in her box's coordinates. */
export function toWindows(
  ctx: Pick<ShellCtx, "store" | "pages" | "held">,
  host: HTMLElement,
  /** Her box's top left in `host`. */
  at: Point,
  moons: readonly MoonFace[],
): MoonFace[] {
  if (!moons.length) return [];
  const front = new Set(windowsOf(ctx.store.get()).map((w) => w.id));
  const centre = { x: at.x + BODY.cx, y: at.y + BODY.cy };
  return moons.map((moon) => {
    const p = moon.view ? endOf(ctx, host, moon.view, centre, front) : undefined;
    return p ? { ...moon, window: { x: p.x - at.x, y: p.y - at.y } } : moon;
  });
}

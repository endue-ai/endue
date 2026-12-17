/**
 * Which windows are her work's (ADR 0800). A window is an island's when it first appears on the
 * desk while one of her tools is at its app: a task still open has a call under way to the app the
 * window shows, or had one a moment ago (an app can answer before its window is laid out). It is
 * the person's, and stays where it opened, when the person opened it, when she opened it for them
 * with the desk's open and focus tools or an app's `<id>.open` (`opens.ts`), and when it floats,
 * fills a part of the app or is pinned: those keep their place by their own rules. Pure but for
 * `Atwork`, which remembers which apps she was at a moment ago.
 */
import { lineOf } from "../eris/task-lines";
import { type ErisTask, isOpen } from "../eris/tasks";
import { endsIn } from "../eris/threads-mount";
import { appOf } from "../instances";
import { windowsOf } from "../shell/actions";
import type { DeskState } from "../shell/state";
import { windowApps } from "../surface/placed";

/** How long after her call to an app ended a window of it may still be her work's. */
export const CLAIM_MS = 1500;
const APP = "app:";
/** The desk's own tools answer as this provider: no window is theirs. */
const DESK = "desk";

/** Whether window `id` shows app `app`: its own surface, one it holds, or another of its windows. */
export const showsApp = (s: DeskState, id: string, app: string): boolean =>
  endsIn(s, { provider: app })(id) || windowApps(s, id).some((key) => appOf(key) === app);

/** The apps `t` has a call under way to. */
function appsAt(t: ErisTask): string[] {
  return (t.steps ?? [])
    .filter((r) => r.kind === "app" && !r.os && (r.state === "working" || r.state === "needs"))
    .map((r) => r.key.slice(APP.length))
    .filter((app) => app && app !== DESK);
}

/** The apps her open tasks are at, each with its line, and those they left a moment ago. */
export class AtWork {
  /** By line and app: when she was last seen at it. */
  readonly #seen = new Map<string, { line: number; app: string; at: number }>();
  /** When a call that opens a window for the person was last under way. */
  #shown = Number.NEGATIVE_INFINITY;

  /** Read the tasks as they are at `now`. */
  update(tasks: readonly ErisTask[], now: number): void {
    for (const t of tasks.filter(isOpen)) {
      if ((t.shows ?? 0) > 0) this.#shown = now;
      const line = lineOf(t);
      for (const app of appsAt(t)) this.#seen.set(`${line}:${app}`, { line, app, at: now });
    }
    for (const [key, seen] of this.#seen) if (now - seen.at > CLAIM_MS) this.#seen.delete(key);
  }

  /** Whether a window that appears at `now` is one she opens for the person. */
  shows(now: number): boolean {
    return now - this.#shown <= CLAIM_MS / 5;
  }

  /** The line whose work opened window `id`, if her tool at its app did. */
  claim(s: DeskState, id: string, now: number): number | undefined {
    if (this.shows(now)) return undefined;
    const p = windowsOf(s).find((w) => w.id === id);
    if (!p || p.floating || p.fill || p.restore || p.pinned) return undefined;
    // The line she was at its app last, if more than one was.
    const lines = [...this.#seen.values()]
      .filter((seen) => now - seen.at <= CLAIM_MS && showsApp(s, id, seen.app))
      .sort((a, b) => b.at - a.at);
    return lines[0]?.line;
  }
}

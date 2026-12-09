// The desk the motion gate measures (`e2e/perf/motion.ts`, #247): started from a bundle with a fresh
// data folder, the e2e init (no first run) and the repository's apps, whose windows it opens
// (`apps.ts`); headless unless `screen` (frames rendered off screen, so no
// screen, pointer or keyboard of the machine's is needed); with a frame trace. The shake and its
// captures are the shell's (`compositor_input { shake }`), as is the sway of the app window
// (`compositor_window { sway }`, #258); a poke makes every page in sight paint; the busy shake
// holds the main thread meanwhile (`compositor_input { busy }`, #249).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { type CefDesk, dataDir, freePort, launchCef } from "../../support/cef.ts";
import { type BundleProcess, ofBundle } from "../lib/bundle-processes.ts";
import { gripOf, swingRoom } from "../lib/motion.ts";
import { APPS } from "./apps.ts";
import { session, shell, targets, until } from "./devtools.ts";
import { DeskSocket, socketPath } from "./socket.ts";

export interface MotionDesk {
  /** Whether the desk's page came to rest before the shakes. */
  rested?: boolean;
  /** The bundle the desk runs from: a desk it started again (ADR 0202) runs from it too. */
  app: string;
  port: number;
  home: string;
  log: string;
  trace: string;
  desk: CefDesk;
}

export interface WindowAt {
  id: string;
  rect: number[];
  focused: boolean;
  /** Its title's free room, from its left and its right edge: where its title bar drags. */
  titleInsets?: number[];
}

// biome-ignore lint/suspicious/noExplicitAny: compositor_stats is the shell's free-form JSON
export type Stats = any;

/** Start the desk under `home` (its data folder emptied first) and wait for its windows' pages. */
export async function startDesk(opts: {
  binary: string;
  root: string;
  home: string;
  log: string;
  trace: string;
  screen: boolean;
  windows: number;
}): Promise<MotionDesk> {
  const { binary, root, home, log, trace } = opts;
  rmSync(dataDir(home), { recursive: true, force: true });
  rmSync(trace, { force: true });
  mkdirSync(home, { recursive: true });
  // The terminal app's shell, quiet and the same each run.
  if (!existsSync(join(home, ".zshrc"))) writeFileSync(join(home, ".zshrc"), "PROMPT='%# '\n");
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(XDG_|DESK_)/.test(k)) env[k] = v;
  Object.assign(env, {
    HOME: home,
    DESK_APP_DIRS: join(root, "apps"),
    DESK_INIT: join(root, "e2e/fixtures/init-no-first-run.yaml"),
    DESK_FRAME_TRACE: trace,
    // The runner answers the opened files' prompts over the desk socket (openers.ts).
    DESK_SOCKET_ANSWERS: "1",
    ...(opts.screen ? {} : { DESK_COMPOSITOR_HEADLESS: "1" }),
    // Another choice of Chromium's full pipeline (`pipeline.rs`), or the desk without its catch-up
    // (`catch_up.rs`), measured against the desk's (ADR 0210).
    ...Object.fromEntries(
      ["DESK_FULL_PIPELINE", "DESK_CATCH_UP"].flatMap((k) =>
        process.env[k] ? [[k, process.env[k]]] : [],
      ),
    ),
  });
  const port = await freePort();
  const desk = await launchCef({ binary, env, log, home, port, timeoutMs: 90_000 });
  const app = binary.slice(0, binary.indexOf(".app/") + ".app/".length);
  const run: MotionDesk = { app, port, home, log, trace, desk };
  // No OS focus comes to a headless window or under a locked screen: the desk is told it has it,
  // so its surfaces run at the front window's pace, as the app e2e does.
  await focus(port);
  await until(60_000, () => openApps(home));
  const ready = await until(60_000, async () => {
    const stats: Stats = await shell(port, "compositor_stats");
    const windows = (stats.windows ?? []) as WindowAt[];
    const painted = windows.every((w) => stats.pages?.[`window:${w.id}`]?.texture);
    return windows.length >= opts.windows && painted;
  });
  if (!ready) {
    await stopDesk(run);
    throw new Error(`the desk's ${opts.windows} windows did not paint their pages within 60 s`);
  }
  // The desk's page paints every frame for its first seconds (the first layout's glides, Eris's
  // entrance): the shake waits until it rests, as a person's desk mostly is.
  run.rested = await rested(trace, 1_500, 45_000);
  return run;
}

/** Open the apps' windows. Fails while the desk still starts. */
async function openApps(home: string): Promise<boolean> {
  const desk = await DeskSocket.connect(socketPath(home));
  try {
    for (const app of APPS) await desk.run("desk.apps.open", { app });
    return true;
  } finally {
    desk.close();
  }
}

/** Whether the desk's page painted nothing for `quiet` ms, within `ms`: the trace's attaches. */
async function rested(trace: string, quiet: number, ms: number): Promise<boolean> {
  const at = await until(ms, () => {
    const lines = readFileSync(trace, "utf8").split("\n");
    const start = lines.find((l) => l.includes('"e":"start"'));
    if (!start) return false;
    const now = Date.now() - (JSON.parse(start) as { f: { wallMs: number } }).f.wallMs;
    const paint = lines.findLast((l) => l.includes('"surface":"desk"') && l.includes('"attach"'));
    const last = paint ? (JSON.parse(paint) as { t: number }).t : 0;
    return now - last >= quiet;
  });
  return at === true;
}

/** Tell the desk its window has the OS focus. */
export const focus = (port: number) =>
  shell(port, "compositor_input", { events: [{ type: "windowFocused", focused: true }] });

/** The windows of the desktop in front, back to front, and the screen in logical pixels. */
export async function windows(port: number): Promise<{ screen: number[]; windows: WindowAt[] }> {
  const stats: Stats = await shell(port, "compositor_stats");
  const scale = ((await shell(port, "compositor_input_state")) as Stats).scale || 1;
  const [w = 0, h = 0] = stats.page?.texture ?? [];
  return { screen: [w / scale, h / scale], windows: stats.windows ?? [] };
}

/** Pointer events fed as winit's: a press at `from`, moves to `to`, a release. */
export async function drag(port: number, from: number[], to: number[]): Promise<void> {
  const [x0 = 0, y0 = 0] = from;
  const [x1 = 0, y1 = 0] = to;
  const moves = Array.from({ length: 10 }, (_, i) => ({
    type: "pointerMoved",
    x: x0 + ((x1 - x0) * (i + 1)) / 10,
    y: y0 + ((y1 - y0) * (i + 1)) / 10,
  }));
  const feed = (events: unknown[]) => shell(port, "compositor_input", { logical: true, events });
  await feed([{ type: "pointerMoved", x: x0, y: y0 }]);
  await feed([{ type: "pointerButton", button: "left", pressed: true }]);
  await delay(300);
  for (const move of moves) {
    await feed([move]);
    await delay(16);
  }
  await feed([{ type: "pointerButton", button: "left", pressed: false }]);
  await delay(800);
}

/**
 * Drag window `id` by its title bar to where a shake of ±`amp` px stays on the desk, on whole
 * pixels (`swingRoom`), and say where to grip it then. A drop near a neighbour's edge may pull it
 * flush (desk-wm's `MAGNET`, 10 px), so its place is read again after each drag. Throws when it
 * has no title bar to grip or no such place.
 */
export async function placeToSwing(
  port: number,
  id: string,
  amp: number,
): Promise<{ at: number[] }> {
  const read = async () => {
    const { screen: [sw = 0] = [], windows: all } = await windows(port);
    const w = all.find((w) => w.id === id);
    if (!w) throw new Error(`no window ${id} on the desk: ${all.map((w) => w.id)}`);
    const grip = gripOf(w.rect, w.titleInsets);
    if (!grip) throw new Error(`${id} has no title bar to grip: ${w.rect}`);
    return { rect: w.rect, sw, grip, move: swingRoom(w.rect, sw, amp) };
  };
  let now = await read();
  for (let tries = 0; tries < 2 && now.move && (now.move[0] || now.move[1]); tries++) {
    const [gx, gy] = now.grip;
    await drag(port, now.grip, [gx + now.move[0], gy + now.move[1]]);
    now = await read();
  }
  if (!now.move || Math.abs(now.move[0]) >= 1)
    throw new Error(
      `${id} cannot swing ±${amp} px: it is at ${now.rect.map(Math.round)} on a screen ${now.sw} wide`,
    );
  return { at: now.grip };
}

/** Run one shake and wait for its end in the trace. */
export async function shake(run: MotionDesk, args: Record<string, unknown>): Promise<void> {
  const done = () => (readFileSync(run.trace, "utf8").match(/"phase":"done"/g) ?? []).length;
  const before = done();
  await focus(run.port);
  await shell(run.port, "compositor_input", { shake: args });
  const wait = Number(args.durationMs ?? 3000) + 15_000;
  if (!(await until(wait, () => done() > before))) {
    throw new Error(`the shake ${String(args.tag)} did not end within ${wait / 1000} s`);
  }
}

/** One shake while the main thread is held `busy.ms` right after a frame is handed, every
 * `busy.everyMs` (`compositor_input { busy }`, #249): the render thread draws on all the same. */
export async function busyShake(
  run: MotionDesk,
  args: Record<string, unknown>,
  busy: { ms: number; everyMs: number },
): Promise<void> {
  let on = true;
  const holds = (async () => {
    while (on) {
      await delay(busy.everyMs);
      if (on) await shell(run.port, "compositor_input", { busy: busy.ms }).catch(() => undefined);
    }
  })();
  await shake(run, args).finally(() => {
    on = false;
  });
  await holds;
}

/** The app window's frame in logical pixels, as `compositor_window { frame }` reads and sets it. */
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Start swaying the app window (#258); it answers the frame it swayed from, around and to. */
export async function sway(
  run: MotionDesk,
  args: Record<string, unknown>,
): Promise<{ from: Frame; mid: Frame; to: Frame }> {
  return shell(run.port, "compositor_window", { sway: args });
}

/** Wait for the `n`th sway to end in the trace. */
export async function swayed(run: MotionDesk, n: number, ms: number): Promise<boolean> {
  const ended = () =>
    readFileSync(run.trace, "utf8")
      .split("\n")
      .filter((l) => l.includes('"e":"sway"') && l.includes('"phase":"end"')).length;
  return (await until(ms, () => ended() >= n)) === true;
}

/** Set the app window's frame, as a person's drag of its corner would. */
export const setFrame = (port: number, frame: Frame) => shell(port, "compositor_window", { frame });

/** Window `window` filling `fill` of the app (`full`, `left`, `top-right`, ...), as a snap does. */
export const snap = (port: number, window: string, fill: string) =>
  shell(port, "compositor_wm", { op: { op: "snap", fill }, window });

/** The composed frame read back to `path`. */
export const capture = (port: number, path: string) => shell(port, "compositor_capture", { path });

/** Which surface a DevTools page target is: the desk's page, a window's page or an app's. */
function surfaceOf(t: { url: string; title: string }): string {
  if (t.url === "desk-app://app/index.html") return "desk";
  if (t.url.startsWith("desk-app-surface://")) return new URL(t.url).host;
  if (t.title.startsWith("desk-window:")) return `window:${t.title.slice("desk-window:".length)}`;
  return "";
}

/** Each surface's paints so far, by surface. */
function paints(stats: Stats): Record<string, number> {
  const out: Record<string, number> = { desk: stats.page?.paints ?? 0 };
  for (const [k, v] of Object.entries<Stats>(stats.pages ?? {})) out[k] = v.counts?.paints ?? 0;
  for (const [k, v] of Object.entries<Stats>(stats.surfaces ?? {})) out[k] = v.counts?.paints ?? 0;
  return out;
}

const SHOWN = "Live { hidden: false }";
/** A two-pixel, all but clear touch of the page, gone two frames later: it paints twice. */
const TOUCH = `(() => { const d = document.createElement("div");
  d.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;background:rgba(127,127,127,0.02);pointer-events:none;z-index:2147483647";
  (document.body ?? document.documentElement).appendChild(d);
  requestAnimationFrame(() => requestAnimationFrame(() => d.remove())); return true; })()`;

/** Touch every page in sight (the desk's, each window's, each app's shown and awake) and say
 * which painted nothing within 1.5 s. */
export async function poke(port: number): Promise<{ poked: string[]; unpainted: string[] }> {
  const before: Stats = await shell(port, "compositor_stats");
  const shown = new Set<string>(["desk"]);
  for (const [k, v] of Object.entries<Stats>(before.pages ?? {}))
    if (v.state === SHOWN) shown.add(k);
  for (const [k, v] of Object.entries<Stats>(before.surfaces ?? {})) {
    if (v.state === SHOWN && !v.asleep && v.pieces?.length) shown.add(k);
  }
  const poked: string[] = [];
  for (const target of await targets(port)) {
    const surface = surfaceOf(target);
    if (target.type !== "page" || !shown.has(surface)) continue;
    const page = await session(target);
    try {
      await page.evaluate(TOUCH);
      poked.push(surface);
    } finally {
      page.close();
    }
  }
  const from = paints(before);
  await delay(1_500);
  const to = paints(await shell(port, "compositor_stats"));
  const unpainted = poked.filter((s) => (to[s] ?? 0) <= (from[s] ?? 0));
  return { poked, unpainted };
}

/** Quit the desk, then end whatever of its bundle outlived it (what it ended): a renderer helper
 * reparented to launchd, and a desk that started again (ADR 0202), whose parent has quit and which
 * may still be starting, before its trace's `start` line names it. */
export async function stopDesk(run: MotionDesk): Promise<BundleProcess[]> {
  await run.desk.stop();
  return endBundle(run.app);
}

/** Every process that runs from the bundle `app` now, whatever its parent. */
export function bundleProcesses(app: string): BundleProcess[] {
  const ps = execFileSync("ps", ["-axww", "-o", "pid=,ppid=,command="], { encoding: "utf8" });
  return ofBundle(ps, app);
}

/** End every process of the bundle `app` until none is found three looks in a row, 250 ms apart
 * (a desk started again may start after the one before it quit), within `ms`: what it ended. */
export async function endBundle(app: string, ms = 10_000): Promise<BundleProcess[]> {
  const ended: BundleProcess[] = [];
  const until = Date.now() + ms;
  for (let quiet = 0; quiet < 3 && Date.now() < until; await delay(250)) {
    const left = bundleProcesses(app);
    quiet = left.length ? 0 : quiet + 1;
    for (const p of left) {
      try {
        process.kill(p.pid, "SIGKILL");
        ended.push(p);
      } catch {
        // Gone already.
      }
    }
  }
  return ended;
}

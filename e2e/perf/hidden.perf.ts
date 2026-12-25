// A desk nobody can see (#155): the main window closed with its red button (it only hides, #583),
// then minimized, each for ten seconds once three have passed, then brought back as the Dock icon
// does it. Measured: the app's own process's CPU as a share of one core, the event loop's turns a
// second (`compositor_stats`' pump.turns), and from the window in sight again to its first composed
// frame: a minimized window comes back through the Dock's animation, 0.5 to 0.7 s that are the OS's
// and not the desk's, so the clock starts when the OS says it is back (kept beside as `backMs`).
// The window goes out of sight through the CEF shell's development command
// `compositor_window` (`to`: what the red button, the minimize button and the Dock icon do). The
// shell says itself that a window it closed went and that one it brought back came (#237); of a
// minimized one the OS says it. Where the OS says nothing of a window out of sight (a locked screen;
// X11 without a window manager), the spec feeds the shell the event the OS would have sent
// (`compositor_window { occluded }`, winit's `Occluded`) and keeps `told: false` beside the values:
// what it checks is the desk's own wait.
import { execFileSync } from "node:child_process";
import { browser } from "@wdio/globals";
import { shellCommand } from "../support/compositor";
import { shellReady } from "../support/desk";
import { appPid } from "../support/driver";
import { openApps } from "../support/windows";
import { cpuPercent, parseCpu } from "./lib/cpu";
import { round1 } from "./lib/stats";
import { APPS } from "./support/apps";
import { measured } from "./support/out";

/** The spin started within about 3 s of the window going out of sight. */
const SETTLE_MS = 3000;
const WINDOW_MS = 10_000;
/** How long the OS may take to say the window went out of sight, or came back. */
const TOLD_MS = 3000;
/** Between two looks at the desk's counts. */
const LOOK_MS = 25;

interface Stats {
  occluded: boolean;
  composed: number;
  presented: number;
  pump: { turns: number };
}

const stats = () => shellCommand<Stats>("compositor_stats");
const window = (args: Record<string, unknown>) => shellCommand("compositor_window", args);
const ps = () =>
  parseCpu(execFileSync("ps", ["-A", "-o", "pid=,ppid=,time=,comm="], { encoding: "utf8" }));

/** The first look within `ms` at which `ok` answers true, and when it was taken. */
async function seen(
  ms: number,
  ok: (stats: Stats) => boolean,
): Promise<{ stats: Stats; at: number } | undefined> {
  const until = Date.now() + ms;
  do {
    const now = await stats();
    if (ok(now)) return { stats: now, at: Date.now() };
    await browser.pause(LOOK_MS);
  } while (Date.now() < until);
  return undefined;
}

/** Whether `ok` answers true within `ms`. */
const within = async (ms: number, ok: (stats: Stats) => boolean) =>
  (await seen(ms, ok)) !== undefined;

/** What one way out of sight cost. */
interface Sight {
  cpuPercent: number | null;
  treePercent: number;
  turnsPerSecond: number;
  shownFrameMs: number | null;
  /** From the window asked back to the OS saying it is in sight; null where the spec said it. */
  backMs: number | null;
  /** Whether the shell or the OS said the window went out of sight (else the spec said it). */
  told: boolean;
  /** Whether the window presented its first frame once back (a locked screen withholds them). */
  presented: boolean;
}

/** The main window put out of sight as `to` does, measured, and brought back. */
async function outOfSight(pid: number, to: "closed" | "minimized"): Promise<Sight> {
  await window({ to });
  const told = await within(TOLD_MS, (s) => s.occluded);
  if (!told) await window({ occluded: true });
  await browser.pause(SETTLE_MS);
  const first = await stats();
  const [before, start] = [ps(), Date.now()];
  await browser.pause(WINDOW_MS);
  const [after, end] = [ps(), Date.now()];
  const last = await stats();
  const seconds = (end - start) / 1000;
  const { app, tree } = cpuPercent(before, after, pid, seconds);
  // Brought back: one frame at once, with whatever changed meanwhile, from the moment the window
  // is in sight again.
  const asked = Date.now();
  await window({ to: "front" });
  const inSight = told ? await seen(TOLD_MS, (s) => !s.occluded) : undefined;
  const backMs = inSight ? inSight.at - asked : null;
  let since = inSight?.at ?? Date.now();
  let drawn =
    inSight !== undefined &&
    (inSight.stats.composed > last.composed ||
      (await within(TOLD_MS, (s) => s.composed > last.composed)));
  if (!drawn) {
    since = Date.now();
    await window({ occluded: false });
    drawn = await within(TOLD_MS, (s) => s.composed > last.composed);
  }
  const shownFrameMs = drawn ? Date.now() - since : null;
  const presented = await within(TOLD_MS, (s) => s.presented > last.presented);
  return {
    cpuPercent: app,
    treePercent: tree,
    turnsPerSecond: round1((last.pump.turns - first.pump.turns) / seconds),
    shownFrameMs,
    backMs,
    told,
    presented,
  };
}

/** The worse of `values`, or null when one is missing. */
const worst = (values: (number | null)[]) =>
  values.some((v) => v === null) ? null : Math.max(...(values as number[]));

describe("a desk out of sight: closed, then minimized", () => {
  it("lets its event loop wait and draws at once when shown again", async () => {
    await shellReady();
    await openApps(...APPS);
    const pid = appPid();
    if (!pid) throw new Error("no desk process");
    const closed = await outOfSight(pid, "closed");
    const minimized = await outOfSight(pid, "minimized");
    const both = [closed, minimized];
    measured("hidden", {
      deskOutOfSight: {
        cpuPercent: worst(both.map((s) => s.cpuPercent)),
        turnsPerSecond: worst(both.map((s) => s.turnsPerSecond)),
        shownFrameMs: worst(both.map((s) => s.shownFrameMs)),
        closed,
        minimized,
        settleMs: SETTLE_MS,
        windowMs: WINDOW_MS,
        platform: `${process.platform}-${process.arch}`,
      },
    });
    // A window that never draws again is no number to judge: it fails here.
    for (const [name, sight] of Object.entries({ closed, minimized })) {
      if (sight.shownFrameMs === null) {
        throw new Error(`${name}, then brought back: no frame within ${TOLD_MS} ms`);
      }
    }
  });
});

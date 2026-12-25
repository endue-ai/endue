// The motion gate (`just perf-motion [check|record] [--debug] [--screen] [--runs N] [--no-build]
// [--home DIR] [--open]`, #247 and #258, ADR 0208): a change to the compositor, desk-wm or the
// off-screen host is judged on rendered pixels while windows move. It builds the optimized shell
// (development commands on), starts it on the Default profile with its apps' windows open, and per run
// shakes one window by its title bar three times (2 Hz, ±200 px, a move every 8 ms): once timed,
// once reading frames back, once with the main thread held 20 ms right after a frame every 250 ms
// (`busy`, #249); then the main scenario (`motion-sway.ts`): the app window itself grown and shrunk
// on two sines (±300 px wide, ±200 px high, 1 to 1.4 Hz, a new frame every 8 ms) while the window
// shakes again. Each fails on fewer frames a second than its display's rate allows (58 at 60 Hz,
// 110 at 120), intervals over 25 ms beyond 1 %, a frame the busy main thread dropped, a mid-motion
// frame where the window shows pixels not its own, a page that stops painting (the desk's own
// included, and an ADR 0202 restart), and a window at rest after a drop at a fractional place
// softer than at a whole pixel; the sway also on a picture laid out for another size and on a
// window off its place once the app window settles. Last, the resize loop (`motion-loop.ts`, #248,
// ADR 0210): the app window resized by four sizes and an app window maximized or restored, a turn
// every 100 ms for 100 turns; it fails on any page that stops painting in or after it. Limits,
// known failures and the baseline live in e2e/perf/motion.json; results in
// e2e/test-results/perf-motion/<variant>. Headless by default: no screen, pointer or keyboard of
// the machine's is used. `--screen` presents to a window, and says too what the display showed of a
// shake over a minute long and of presses (`motion-beat.ts`, #898 and #899). `--debug` measures the
// development build for the record and never fails. `--open` first opens three images, two notes
// and two data files, each in a window of its own (ADR 0212), and measures that desk under its own
// variant.
// Node strips the types.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, homedir, loadavg, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { decodePng } from "../support/png.ts";
import { described } from "./lib/bundle-processes.ts";
import {
  busyDrops,
  captured,
  displayRate,
  type Line,
  parseTrace,
  shakes,
  sharpness,
  strayedFrom,
  timing,
} from "./lib/motion.ts";
import {
  failed,
  type Limits,
  type RunFindings,
  type SwayFindings,
  swayVerdicts,
  table,
  verdicts,
  worst,
  worstSway,
} from "./lib/motion-verdicts.ts";
import { analyzeBeat, type BeatConfig, runBeat } from "./motion-beat.ts";
import { analyzeLoop, type LoopConfig, runLoop } from "./motion-loop.ts";
import { analyzeSway, notSwayed, runSway, type SwayConfig } from "./motion-sway.ts";
import {
  bundleProcesses,
  busyShake,
  endBundle,
  placeToSwing,
  poke,
  shake,
  startDesk,
  stopDesk,
} from "./support/motion-desk.ts";
import { focusWindow, openFiles } from "./support/openers.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const CONFIG = join(here, "motion.json");
const argv = process.argv.slice(2);
const flag = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const mode = argv.find((a) => a === "check" || a === "record") ?? "check";
const debug = argv.includes("--debug");
const screen = argv.includes("--screen");
const runs = Number(flag("--runs") ?? 3);
const open = argv.includes("--open");
const variant = `${debug ? "debug" : "optimized"}-${screen ? "screen" : "offscreen"}${open ? "-open" : ""}`;
const OUT = join(root, "e2e/test-results/perf-motion", variant);
const BUNDLE = join(root, debug ? "target/bundle-motion-debug" : "target/bundle-motion");
const APP = join(BUNDLE, "endue.app");
const BINARY = join(APP, "Contents/MacOS/endue-desk");

interface Config {
  window: string;
  windows: number;
  shake: {
    amp: number;
    periodMs: number;
    stepMs: number;
    durationMs: number;
    captures: number;
    drop: number[];
  };
  sway: SwayConfig;
  /** The busy shake's busy loops: `ms` long, `everyMs` apart (#249). */
  busy: { ms: number; everyMs: number };
  loop: LoopConfig;
  beat: BeatConfig;
  limits: Limits;
  known: Record<string, string>;
  sometimes: Record<string, string>;
  baseline: Record<string, unknown>;
}
const config = JSON.parse(readFileSync(CONFIG, "utf8")) as Config;

function run(command: string, args: string[]): void {
  console.log(`perf-motion: ${command} ${args.join(" ")}`);
  const env = { ...process.env, CARGO_INCREMENTAL: "0" };
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", env });
  if (result.status !== 0) {
    console.error(`perf-motion: ${command} failed`);
    process.exit(1);
  }
}

/** The shell as measured: optimized with debug assertions (its development commands, and the boot's
 * development variables that point it at this checkout's apps and init.yaml), or debug. Its bundler
 * comes from the same command: by itself it would have cargo compile what the two share once more. */
function build(): void {
  run("pnpm", ["--filter", "@endue-ai/desk-app", "build"]);
  const assertions = ["desk-shell", "desk-boot"].flatMap((crate) => [
    "--config",
    `profile.release.package.${crate}.debug-assertions=true`,
  ]);
  run("cargo", [
    "build",
    "-p",
    "desk-shell",
    "-p",
    "desk-shell-bundle",
    "--bins",
    ...(debug ? [] : ["--release", ...assertions]),
  ]);
  rmSync(BUNDLE, { recursive: true, force: true });
  const profile = debug ? "debug" : "release";
  const target = resolve(root, process.env.CARGO_TARGET_DIR ?? "target");
  run(join(target, profile, "desk-shell-bundle"), [BUNDLE, profile]);
}

/** One run: a fresh desk, the window placed at whole pixels, a timed shake, a captured one, a poke;
 * then the sway. */
async function once(n: number): Promise<{
  findings: RunFindings;
  sway: SwayFindings;
  detail: Record<string, unknown>;
}> {
  const dir = join(OUT, `run-${n}`);
  mkdirSync(dir, { recursive: true });
  // Placing the measured window uses the desk socket, which fits 104 bytes on macOS.
  const temp = process.platform === "darwin" ? "/tmp" : tmpdir();
  const home = flag("--home") ?? mkdtempSync(join(temp, "desk-motion-"));
  if (resolve(home) === homedir()) throw new Error("--home must not be your own home");
  const trace = join(dir, "trace.jsonl");
  const log = join(dir, "desk.log");
  const desk = await startDesk({
    binary: BINARY,
    root,
    home,
    log,
    trace,
    screen,
    windows: config.windows,
  });
  try {
    const opened = open ? await openFiles(desk, root) : undefined;
    const { amp, periodMs, stepMs, durationMs, captures, drop } = config.shake;
    // Its title bar, clear of the icon and the tools, where the swing has room, on whole pixels.
    await focusWindow(desk, config.window);
    const { at } = await placeToSwing(desk.port, config.window, amp);
    const swing = { x: at[0], y: at[1], amp, periodMs, stepMs, durationMs };
    await shake(desk, { ...swing, tag: "timed" });
    const path = (name: string) => join(dir, `${name}.png`);
    const spread = Array.from({ length: captures }, (_, i) => ({
      atMs: Math.round(((i + 0.5) * (durationMs - 1000)) / captures),
      path: path(`swing-${String(i).padStart(2, "0")}`),
    }));
    await shake(desk, {
      ...swing,
      durationMs: durationMs - 1000,
      tag: "captured",
      rest: path("rest"),
      captures: spread,
      drop,
      dropped: path("dropped"),
    });
    await busyShake(desk, { ...swing, tag: "busy" }, config.busy);
    if (screen) await runBeat(desk, config.beat, swing, config.window);
    const poked = await poke(desk.port);
    // The stall watch says a page stopped after three asks a second apart (`stall.rs`).
    await delay(4_000);
    const alive = await desk.desk.exits(0).then((gone) => !gone);
    const swayed = alive
      ? await runSway(desk, config.sway, { amp, periodMs, stepMs }, config.window, dir)
      : undefined;
    const looped = swayed?.alive ? await runLoop(desk, config.loop, dir) : undefined;
    // The trace and the log up to the sway's shake are the single shake's; from the loop on, the loop's.
    const lines = parseTrace(readFileSync(trace, "utf8"));
    const text = readFileSync(log, "utf8");
    const press = (l: Line) => l.e === "shake" && l.f.phase === "press" && l.f.tag === "swayed";
    const cut = lines.findIndex(press);
    const shook = cut < 0 ? lines : lines.slice(0, cut);
    const result = analyze(shook, text.slice(0, swayed?.logFrom), poked, alive);
    const loop = analyzeLoop(lines, text, looped);
    result.findings.loopTurns = loop.turns;
    result.findings.loopStopped = loop.stopped;
    result.detail.loop = loop.detail;
    const sway = swayed
      ? analyzeSway(
          lines.slice(0, looped?.linesFrom),
          cut < 0 ? lines.length : cut,
          text.slice(0, looped?.logFrom),
          swayed,
          config.window,
          config.limits,
          screen,
        )
      : undefined;
    if (sway) sway.findings.hz = result.findings.hz;
    result.detail.rested = desk.rested;
    if (opened) result.detail.opened = opened;
    if (screen) result.detail.beat = analyzeBeat(shook);
    result.detail.load = loadavg().map((l) => Math.round(l * 10) / 10);
    result.detail.sway = sway?.detail;
    return { ...result, sway: sway?.findings ?? notSwayed };
  } finally {
    const ended = await stopDesk(desk);
    const desks = ended.filter((p) => !p.command.includes("--type="));
    if (ended.length) {
      console.log(
        `perf-motion: run ${n}: ended ${ended.length} processes its desk left, desks ${described(desks, APP) || "none"}`,
      );
    }
    if (!flag("--home")) rmSync(home, { recursive: true, force: true });
  }
}

/** What the single shakes' trace, frames and poke say. */
function analyze(
  lines: Line[],
  log: string,
  poked: { poked: string[]; unpainted: string[] },
  alive: boolean,
): { findings: RunFindings; detail: Record<string, unknown> } {
  const { limits } = config;
  const all = shakes(lines);
  const timed = all.find((s) => s.tag === "timed");
  const capturedShake = all.find((s) => s.tag === "captured");
  const hz = displayRate(lines);
  const busy = all.find((s) => s.tag === "busy");
  const drops = busy ? busyDrops(busy, hz, screen) : { loops: 0, dropped: 0 };
  const stopped = [
    ...poked.unpainted.map((s) => `${s} painted nothing when touched`),
    ...lines.filter((l) => l.e === "stall").map((l) => `${l.f.surface} stalled (#157 watch)`),
    ...lines.filter((l) => l.e === "replaced").map((l) => `${l.f.surface} replaced: ${l.f.why}`),
    ...(lines.filter((l) => l.e === "start").length > 1
      ? ["the desk started again (ADR 0202)"]
      : []),
    ...(alive ? [] : ["the desk ended"]),
  ];
  const t = timed ? timing(timed, limits.longIntervalMs, screen) : undefined;
  const frames = capturedShake ? captured(capturedShake, config.window) : [];
  const rest = frames.find((f) => f.tag === "rest");
  const img = (p: string) => decodePng(readFileSync(p));
  const restImage = rest ? img(rest.path) : undefined;
  const restSharp = restImage && rest ? sharpness(restImage, rest.rect) : 0;
  const compared = frames
    .filter((f) => f.tag === "swing" && restImage && rest)
    .map((f) => ({ f, s: strayedFrom(rest as never, restImage as never, f, img(f.path)) }));
  const foreign = compared.filter(({ s }) => s.differing >= limits.foreignBlocks);
  const dropped = frames.find((f) => f.tag === "dropped");
  const droppedSharp = dropped ? sharpness(img(dropped.path), dropped.rect) : 0;
  const moved =
    compared.length > 0 && compared.some(({ f }) => Math.abs(f.rect.x - (rest?.rect.x ?? 0)) > 50);
  const invalid =
    !t || t.frames === 0
      ? "no frames traced while the window swung"
      : !rest || !moved
        ? "the window did not move with the pointer"
        : screen && t.unseen > 0
          ? `${t.unseen} frames not presented (a locked or covered screen: run without --screen)`
          : undefined;
  const findings: RunFindings = {
    fps: t?.fps ?? 0,
    longShare: t?.longShare ?? 1,
    intervalP95: t?.intervals.p95 ?? 0,
    intervalMax: t?.intervals.max ?? 0,
    swingFrames: compared.length,
    foreignFrames: foreign.length,
    fromDeskPage: frames.filter((f) => !f.own).length,
    restSharpness: restSharp ? droppedSharp / restSharp : 0,
    stopped,
    loopTurns: 0,
    loopStopped: [],
    hz,
    busyLoops: drops.loops,
    busyDropped: drops.dropped,
    ...(invalid ? { invalid } : {}),
  };
  const detail = {
    timing: t,
    busy: { ...drops, timing: busy ? timing(busy, limits.longIntervalMs, screen) : undefined },
    poked: poked.poked.length,
    frames: compared.map(({ f, s }) => ({ path: f.path, rect: f.rect, own: f.own, ...s })),
    dropped: dropped?.rect,
    stoppedInLog: log.split("\n").filter((l) => /stopped painting|starting a new desk/.test(l)),
  };
  return { findings, detail };
}

async function main(): Promise<void> {
  if (mode !== "check" && mode !== "record")
    throw new Error(`mode is check or record, not ${mode}`);
  // A run stopped before its end (a killed gate) can leave its desks: they would run beside this one's.
  const earlier = await endBundle(APP);
  if (earlier.length) {
    console.log(
      `perf-motion: ended ${earlier.length} processes an earlier run of this bundle left`,
    );
  }
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => void endBundle(APP).finally(() => process.exit(1)));
  }
  if (!argv.includes("--no-build")) build();
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const started = Date.now();
  const results = [];
  for (let n = 1; n <= runs; n++) {
    console.log(`perf-motion: ${variant}, run ${n} of ${runs}`);
    results.push(await once(n));
    console.log(`perf-motion: run ${n}: ${JSON.stringify(results.at(-1)?.findings)}`);
    console.log(`perf-motion: run ${n}, sway: ${JSON.stringify(results.at(-1)?.sway)}`);
    if (screen)
      console.log(`perf-motion: run ${n}: ${JSON.stringify(results.at(-1)?.detail.beat)}`);
  }
  const found = worst(results.map((r) => r.findings));
  const sway = worstSway(results.map((r) => r.sway));
  const all = [
    ...verdicts(found, config.limits, config.known),
    ...swayVerdicts(sway, config.limits, config.known, config.sometimes),
  ];
  const date = new Date().toISOString();
  const commit = spawnSync("git", ["rev-parse", "--short=8", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  });
  const machine = `${cpus()[0]?.model ?? "?"}, ${process.platform}`;
  const load = results.map((r) => (r.detail.load as number[] | undefined)?.[0]);
  const summary = { date, commit: commit.stdout.trim(), machine, variant, runs, load, found, sway };
  writeFileSync(
    join(OUT, "results.json"),
    `${JSON.stringify({ ...summary, verdicts: all, runs: results }, null, 2)}\n`,
  );
  const took = Math.round((Date.now() - started) / 1000);
  console.log(
    `\nperf-motion: ${variant}, ${runs} runs in ${took} s, load average ${load.join(", ")}`,
  );
  if (load.some((l) => (l ?? 0) > cpus().length / 2)) {
    console.log("perf-motion: the machine was busy (load above half its cores): timings run slow");
  }
  console.log(table(all));
  // No process of the bundle outlives the gate, a desk started again for a stall (ADR 0202) included.
  const left = bundleProcesses(APP);
  if (left.length) {
    await endBundle(APP);
    console.error(
      `perf-motion: processes of the bundle left after the gate: ${described(left, APP)}`,
    );
    process.exitCode = 1;
  } else {
    console.log("perf-motion: no process of the bundle is left running");
  }
  if (mode === "record") {
    config.baseline[variant] = summary;
    writeFileSync(CONFIG, `${JSON.stringify(config, null, 2)}\n`);
    console.log(`perf-motion: recorded as the ${variant} baseline in e2e/perf/motion.json`);
  }
  if (debug) {
    console.log(
      "perf-motion: the debug build is measured for the record; the gate is the optimized build",
    );
  } else if (failed(all)) {
    console.error("perf-motion: the motion gate fails (the table above)");
    process.exitCode = 1;
  }
}

main().catch((why: unknown) => {
  console.error(`perf-motion: ${why instanceof Error ? why.message : String(why)}`);
  void endBundle(APP).finally(() => process.exit(1));
});

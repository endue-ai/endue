// One driver and one app per spec file; wdio.conf.ts starts them in beforeSession and ends them in
// afterSession. Each spec runs the app with a fresh HOME (the data folder lives under it), its own
// init.yaml, the built-in apps, the e2e test app, the dock fixture, and no brain (ADR 0144). This module starts
// the desk itself (cef.ts) with DESK_REMOTE_DEBUGGING_PORT and a chromedriver
// (chrome-for-testing.ts) that attaches to that port (`goog:chromeOptions.debuggerAddress`). A
// relaunch (browser.reloadSession) quits the app and starts it again with the same HOME on a port
// of its own: wdio.conf.ts wraps the command with relaunchApp and attaches the new session there.
import { type ChildProcess, spawn } from "node:child_process";
import {
  copyFileSync,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdtempSync,
  renameSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { type CefDesk, cefBinary, dataDir, freePort, launchCef } from "./cef";
import { ensureChromedriver } from "./chrome-for-testing";

/** A folder of apps every spec's app installs as built in: the dock the desk no longer ships (#276). */
export const BUILT_IN_FIXTURES = "e2e/fixtures/built-in";

/** Where wdio.conf.ts tells the specs the app's HOME and stdout log are (support/desk.ts reads them). */
export const HOME_VAR = "E2E_APP_HOME";
export const LOG_VAR = "E2E_APP_LOG";
/**
 * Where startDriver leaves the running app's pid (e2e/perf finds the app's processes from it). The
 * spec files load their own copy of this module, so its state does not reach them: the environment
 * does.
 */
export const APP_VAR = "E2E_APP_PID";
/** When the running app was started (ms since the epoch): e2e/perf's idle memory waits from it. */
export const APP_STARTED_VAR = "E2E_APP_STARTED";
/** Where wdio.conf.ts tells a spec the port of its echo brain (support/echo.ts reads it). */
export const ECHO_VAR = "E2E_ECHO_PORT";

export interface DriverOptions {
  /** The repository root. */
  root: string;
  /** e2e/test-results: the spec's log goes to `<spec>.log` there. */
  results: string;
  spec: string;
  /** The init.yaml in e2e/fixtures the app starts with. */
  init: string;
  /** Variables to set for the app on top of the spec's (undefined leaves one out): e2e/perf. */
  env?: Record<string, string | undefined>;
  /** The app's own arguments (`--background`: as its login item starts it, #237). */
  args?: string[];
}

/** Where the spec's app keeps its login item: `<HOME>/Library/LaunchAgents`, as macOS names it. */
export const loginItems = (appHome: string) => join(appHome, "Library/LaunchAgents");

let driver: ChildProcess | undefined;
let home: string | undefined;
/** The spec's app: the desk running or starting now, and how to start one on a port. */
let app:
  | { desk?: CefDesk; start: (port: number, spawned: (desk: CefDesk) => void) => Promise<CefDesk> }
  | undefined;

/** Where chromedriver finds the desk on `port`. */
const debuggerAddress = (port: number) => `127.0.0.1:${port}`;

type Capabilities = Record<string, unknown>;

/**
 * `requested` (a session's capabilities, plain or W3C's `alwaysMatch`) attached to the desk at
 * `address`, for the session a relaunch starts.
 */
export function attachedTo(requested: Capabilities, address: string): Capabilities {
  const always = requested.alwaysMatch as Capabilities | undefined;
  if (always) return { ...requested, alwaysMatch: attachedTo(always, address) };
  const chrome = (requested["goog:chromeOptions"] ?? {}) as Capabilities;
  return { ...requested, "goog:chromeOptions": { ...chrome, debuggerAddress: address } };
}

/** The one DESK_* of the runner's the app takes: no window of a spec's on the person's screen. */
export const HEADLESS_VAR = "DESK_COMPOSITOR_HEADLESS";

/**
 * How many desks a run has at once: `DESK_E2E_DESKS`, else four off screen, where none takes the
 * screen, the pointer or the keys from another, and one in sight. A CI runner has the processors for
 * one.
 */
export function desksAtOnce(env: NodeJS.ProcessEnv = process.env): number {
  const asked = Number(env.DESK_E2E_DESKS);
  if (Number.isInteger(asked) && asked > 0) return asked;
  return env[HEADLESS_VAR] && !env.CI ? 4 : 1;
}

/**
 * The runner's environment without XDG_* (so the data folder follows HOME) or DESK_* (but
 * HEADLESS_VAR), plus the spec's.
 */
export function appEnv(
  root: string,
  appHome: string,
  init: string,
  extra: Record<string, string | undefined> = {},
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!/^(XDG_|DESK_)/.test(key) || key === HEADLESS_VAR) env[key] = value;
  }
  const spec: NodeJS.ProcessEnv = {
    ...env,
    HOME: appHome,
    DESK_INIT: join(root, "e2e/fixtures", init),
    // Off screen, nothing of a spec's desk is in the menu bar of the person at the computer either.
    ...(env[HEADLESS_VAR] ? { DESK_NO_TRAY: "1" } : {}),
    // Each spec starts in a new home without downloading live model weights.
    HF_HUB_OFFLINE: "1",
    // The desk ships no dock (#276). The specs keep one on the bottom edge, installed as a
    // built-in app is (its manifest's permissions granted): the edge bar the window manager
    // keeps windows clear of, and the tiles a surface is put away and opened with.
    DESK_APP_DIRS: [join(root, "apps"), join(root, BUILT_IN_FIXTURES)].join(delimiter),
    DESK_DEV_APPS: join(root, "e2e/fixtures/app-e2e-hello"),
    // The one place a development build writes a login item (#237): under the spec's HOME, never
    // among the person's.
    DESK_LOGIN_ITEMS: loginItems(appHome),
    // The specs' desk has no brain but the one a spec starts. A line its brain cannot answer goes
    // down the order (ADR 0902), and the computer's own Codex, Claude Code or model server must
    // not answer it, nor load a model for it.
    DESK_CODEX_PATH: join(appHome, "no-codex"),
    DESK_CLAUDE_PATH: join(appHome, "no-claude"),
    DESK_OLLAMA_URL: "http://127.0.0.1:9",
  };
  for (const [key, value] of Object.entries(extra)) {
    if (value === undefined) delete spec[key];
    else spec[key] = value;
  }
  return spec;
}

/**
 * Start the spec's driver and its app and wait until both answer. Returns the capabilities the
 * session needs on top of wdio.conf.ts's: the driver's port, its own, for other desks under test may
 * be on this machine, and the app's DevTools address.
 */
export async function startDriver(options: DriverOptions): Promise<Record<string, unknown>> {
  const { root, results, spec, init, env, args } = options;
  // A short HOME on macOS: the desk socket's path must stay under its 104 bytes (Library/Application
  // Support/... is long, and the system temp folder is too).
  home = mkdtempSync(join(process.platform === "darwin" ? "/tmp" : tmpdir(), "desk-e2e-"));
  const log = join(results, `${spec}.log`);
  rmSync(log, { force: true });
  process.env[HOME_VAR] = home;
  process.env[LOG_VAR] = log;
  const appHome = home;
  const start = (port: number, spawned: (desk: CefDesk) => void) =>
    launchCef({
      binary: cefBinary(root),
      env: appEnv(root, appHome, init, env),
      log,
      home: appHome,
      port,
      args,
      spawned,
    });
  const binary = await ensureChromedriver();
  const driverLog = join(results, `${spec}.chromedriver.log`);
  const driverPort = await freePort();
  await startChromedriver(binary, driverPort, driverLog);
  const port = await freePort();
  const started = Date.now();
  const current: NonNullable<typeof app> = { start };
  app = current;
  const desk = await start(port, (spawned) => {
    current.desk = spawned;
  });
  setAppPid(desk.pid, started);
  return { port: driverPort, "goog:chromeOptions": { debuggerAddress: debuggerAddress(port) } };
}

/**
 * Quit the app as the person does and start it again with the same HOME, for
 * browser.reloadSession: the address of its DevTools, for the new session, or undefined when the
 * spec's app ended meanwhile. The quit ends every page, so the session policy saves on its
 * pagehide. The new desk takes a port of its own: whatever may still hold the last one cannot keep
 * it from starting. Until it is ready, the spec's stop reaches it.
 */
export async function relaunchApp(): Promise<string | undefined> {
  const current = app;
  if (!current) return undefined;
  await current.desk?.stop();
  current.desk = undefined;
  const port = await freePort();
  // The spec's session ended while the last desk quit (a test that timed out): start none.
  if (app !== current) return undefined;
  const started = Date.now();
  const desk = await current.start(port, (spawned) => {
    current.desk = spawned;
  });
  if (app !== current) {
    await desk.stop();
    return undefined;
  }
  setAppPid(desk.pid, started);
  return debuggerAddress(port);
}

function setAppPid(pid: number | undefined, started = Date.now()): void {
  if (pid === undefined) {
    delete process.env[APP_VAR];
    delete process.env[APP_STARTED_VAR];
    return;
  }
  process.env[APP_VAR] = String(pid);
  process.env[APP_STARTED_VAR] = String(started);
}

/** Start chromedriver on `port` with its output in `log`, and wait until it answers /status. */
async function startChromedriver(command: string, port: number, log: string): Promise<void> {
  const out = createWriteStream(log, { flags: "a" });
  const child = spawn(command, [`--port=${port}`], { stdio: ["ignore", "pipe", "pipe"] });
  driver = child;
  // Both streams go to one log; it ends when the driver does.
  child.stdout?.pipe(out, { end: false });
  child.stderr?.pipe(out, { end: false });
  child.once("exit", () => out.end());

  const gone = new Promise<never>((_, reject) => {
    child.once("error", (error) =>
      reject(new Error(`${command} did not start (${error.message}); install chromedriver`)),
    );
    child.once("exit", (code) => reject(new Error(`${command} exited (${code}); see ${log}`)));
  });
  gone.catch(() => {});
  await Promise.race([answering(command, port), gone]);
}

/** The running app's pid (its CEF helpers are processes under it). */
export function appPid(): number | undefined {
  const pid = Number(process.env[APP_VAR]);
  return Number.isInteger(pid) && pid > 0 ? pid : undefined;
}

/** The driver answers /status once it is up. */
async function answering(command: string, port: number): Promise<void> {
  const until = Date.now() + 15_000;
  while (Date.now() < until) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/status`);
      if (response.ok) return;
    } catch {
      // not listening yet
    }
    await delay(100);
  }
  throw new Error(`${command} did not answer on port ${port} within 15 s`);
}

/**
 * Set `spec`'s records of a try that failed aside in `results` (`<spec>.first-try.log`), where the
 * next try begins its own: what a test does once in many runs is told by the try that failed alone.
 */
export function keepTry(results: string, spec: string): void {
  for (const kind of ["log", "chromedriver.log", "frames.jsonl"]) {
    const record = join(results, `${spec}.${kind}`);
    if (existsSync(record)) renameSync(record, join(results, `${spec}.first-try.${kind}`));
  }
}

/** Keep the app state used by the failure checks alongside the screenshot. */
export function saveData(to: string, data = home && dataDir(home)): void {
  if (!data || !lstatSync(data, { throwIfNoEntry: false })?.isDirectory()) return;
  const stage = mkdtempSync(join(dirname(to), ".endue-failure-"));
  try {
    for (const name of ["store.json", "apps.json", "last-start.json"]) {
      const from = join(data, name);
      if (lstatSync(from, { throwIfNoEntry: false })?.isFile()) {
        copyFileSync(from, join(stage, name));
      }
    }
    rmSync(to, { recursive: true, force: true });
    renameSync(stage, to);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

/** End the spec's app (the one running, or one still starting) and driver, and remove its HOME. */
export async function stopDriver(): Promise<void> {
  const child = driver;
  driver = undefined;
  const ending = app;
  app = undefined;
  await ending?.desk?.stop();
  setAppPid(undefined);
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill("SIGTERM");
    const ended = await Promise.race([exited.then(() => true), delay(5_000).then(() => false)]);
    if (!ended) child.kill("SIGKILL");
  }
  if (home) rmSync(home, { recursive: true, force: true });
  home = undefined;
}

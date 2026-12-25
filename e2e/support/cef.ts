// The desk as the app e2e drives it (ADR 0144): the debug build `just build-shell` writes (on macOS
// its .app bundle; a release build never opens the debugging port), started with the spec's
// environment and DESK_REMOTE_DEBUGGING_PORT, its stdout and stderr appended to the spec's log.
// A start is in once it printed the ready line, or marked itself ready in last-start.json (safe mode
// puts its notice on the status line instead), and its DevTools answer; chromedriver attaches there.
// Each desk leads a process group of its own (POSIX), so its stop also ends what it left behind (a
// desk it started again, a program that outlived it), and a runner that ends with a desk still
// starting kills that group as it exits: no test desk outlives the run.
import { type ChildProcess, spawn } from "node:child_process";
import { closeSync, openSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

/** The desk's binary: DESK_APP, else the debug build `just build-shell` leaves. */
export function cefBinary(root: string, platform = process.platform): string {
  if (process.env.DESK_APP) return resolve(process.env.DESK_APP);
  if (platform === "darwin") {
    return join(root, "target/bundle/endue.app/Contents/MacOS/endue-desk");
  }
  return join(root, "target/debug", platform === "win32" ? "endue-desk.exe" : "endue-desk");
}

/** The desk's data folder under `home`, as the desk names it (desktop/desk/shell/src/paths.rs). */
export function dataDir(home: string, platform = process.platform): string {
  if (platform === "darwin") return join(home, "Library/Application Support/ai.endue.desktop");
  if (platform === "win32") return join(home, "AppData/Roaming/ai.endue.desktop");
  return join(home, ".local/share/ai.endue.desktop");
}

/** The process groups of the desks started here that may still hold a process. */
const groups = new Set<number>();
const ownGroups = process.platform !== "win32";

/** Send `signal` to process group `group`: whether the group still had a process. */
function signalGroup(group: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-group, signal);
    return true;
  } catch {
    return false;
  }
}

// The runner may end while a desk is still starting (a test that timed out during a relaunch, a
// stopped run): nothing is awaited at exit, so the groups are killed at once.
process.once("exit", () => {
  for (const group of groups) signalGroup(group, "SIGKILL");
});

/**
 * End what is left of process group `group` once its desk quit: its helpers end with it, anything
 * else is asked to end, then killed.
 */
async function endGroup(group: number): Promise<void> {
  for (const signal of ["SIGTERM", "SIGKILL"] as const) {
    if (!signalGroup(group, 0)) break;
    signalGroup(group, signal);
    const until = Date.now() + 5_000;
    while (signalGroup(group, 0) && Date.now() < until) await delay(100);
  }
  groups.delete(group);
}

/** A port nothing listens on now. */
export function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => done(typeof address === "object" && address ? address.port : 0));
    });
  });
}

/** Whether `text` (the log since this start) or last-start.json says this start reached ready. */
export function startedReady(text: string, lastStart: unknown, pid: number | undefined): boolean {
  if (/^(?:endue|desk) ready/m.test(text)) return true;
  const record = lastStart as { pid?: number; phase?: string } | undefined;
  return record?.phase === "ready" && record.pid === pid;
}

export interface CefOptions {
  binary: string;
  env: NodeJS.ProcessEnv;
  /** The spec's log: the app's stdout and stderr are appended to it. */
  log: string;
  home: string;
  port: number;
  /** The desk's own arguments: `--background`, as its login item starts it (#237). */
  args?: string[];
  timeoutMs?: number;
  /** How long its DevTools gets for each answer. */
  answerMs?: number;
  /** Told the desk as soon as it was started, before it is ready, so a stop can reach it. */
  spawned?: (desk: CefDesk) => void;
}

export interface CefDesk {
  readonly pid: number | undefined;
  /** Whether the process is gone within `ms` (the shell quits once its browser closed). */
  exits(ms: number): Promise<boolean>;
  /**
   * Quit as the person does (DevTools' Browser.close: every page ends, its pagehide saves, and the
   * shell's own Quit runs), then SIGTERM after 10 s and SIGKILL after 10 more; resolves once the
   * process is gone, and what it left in its process group too.
   */
  stop(): Promise<void>;
}

const sizeOf = (file: string) => {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
};

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

/** A desk whose main thread hangs still takes DevTools' connection and never answers on it. */
const ANSWER_MS = 5_000;

/** Ask the browser on `port` to close over DevTools; false when it did not take the message. */
export async function closeBrowser(port: number, answerMs = ANSWER_MS): Promise<boolean> {
  try {
    const signal = AbortSignal.timeout(answerMs);
    const version = await fetch(`http://127.0.0.1:${port}/json/version`, { signal });
    const { webSocketDebuggerUrl: url } = (await version.json()) as {
      webSocketDebuggerUrl?: string;
    };
    if (!url) return false;
    const socket = new WebSocket(url);
    return await new Promise<boolean>((done) => {
      const timer = setTimeout(() => done(false), answerMs);
      socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: "Browser.close" }));
      socket.onmessage = () => {
        clearTimeout(timer);
        done(true);
      };
      socket.onerror = () => {
        clearTimeout(timer);
        done(false);
      };
    }).finally(() => socket.close());
  } catch {
    return false;
  }
}

async function devtoolsAnswer(port: number, answerMs: number): Promise<boolean> {
  try {
    const signal = AbortSignal.timeout(answerMs);
    const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal });
    const targets = (await response.json()) as Array<{ type?: string; url?: string }>;
    return targets.some((t) => t.type === "page" && t.url?.startsWith("desk-app://"));
  } catch {
    return false;
  }
}

/** Start the CEF desk and wait until it is in: the ready line and its DevTools page. */
export async function launchCef(options: CefOptions): Promise<CefDesk> {
  const { binary, env, log, home, port, args = [], spawned } = options;
  const { timeoutMs = 60_000, answerMs = ANSWER_MS } = options;
  const from = sizeOf(log);
  const out = openSync(log, "a");
  let child: ChildProcess;
  try {
    child = spawn(binary, args, {
      env: { ...env, DESK_REMOTE_DEBUGGING_PORT: String(port) },
      stdio: ["ignore", out, out],
      // A group of its own (POSIX: a session too), led by the desk: its id is the desk's pid.
      detached: ownGroups,
    });
  } finally {
    closeSync(out);
  }
  const group = ownGroups ? child.pid : undefined;
  if (group !== undefined) groups.add(group);
  const exited = new Promise<number | null>((done) => {
    child.once("exit", (code) => done(code));
    child.once("error", () => done(-1));
  });
  let gone = false;
  void exited.then(() => {
    gone = true;
  });
  const exits = (ms: number) =>
    Promise.race([exited.then(() => true), delay(ms).then(() => false)]);
  const desk: CefDesk = {
    pid: child.pid,
    exits,
    async stop() {
      if (!gone && !((await closeBrowser(port, answerMs)) && (await exits(10_000)))) {
        child.kill("SIGTERM");
        if (!(await exits(10_000))) {
          child.kill("SIGKILL");
          await exited;
        }
      }
      if (group !== undefined) await endGroup(group);
    },
  };
  spawned?.(desk);

  const lastStart = join(dataDir(home), "last-start.json");
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (gone) throw new Error(`the CEF desk (${binary}) exited before it was ready; see ${log}`);
    const text = readFileSync(log, "utf8").slice(from);
    if (/^(?:endue|desk) cannot reach the core/m.test(text)) {
      await desk.stop();
      throw new Error(`the CEF desk cannot reach its core; see ${log}`);
    }
    const ready = startedReady(text, readJson(lastStart), child.pid);
    if (ready && (await devtoolsAnswer(port, answerMs))) return desk;
    await delay(200);
  }
  await desk.stop();
  throw new Error(`the CEF desk was not ready within ${timeoutMs / 1000} s; see ${log}`);
}

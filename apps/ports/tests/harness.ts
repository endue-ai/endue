// What the tests share: the page and the app on the owners' fixtures, with a bridge that answers their
// programs and writes down what is asked, and a clock, a page and frames only the test moves.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { messagesFor } from "../../../packages/app-sdk/src/messages";
import { type Fixture, macos } from "../../owners/tests/fixtures";
import { startPorts } from "../ui/start.js";
import { end } from "./machine";

export { end };

export const app = join(import.meta.dirname, "..");
export const json = (path: string) => JSON.parse(readFileSync(join(app, path), "utf8"));

/** When the fixtures' computers are looked at, in the computer's own time, as ps writes it. */
export const START = new Date("2026-11-29T09:00:00").getTime();

/** The words of one of the app's catalogs. */
export async function words(language = "en") {
  const messages = messagesFor({ language, folder: "messages", load: async (path) => json(path) });
  await messages.ready;
  return messages;
}

/** What a computer's programs and the three commands answer. A test may change it between samples. */
export type Computer = Pick<Fixture, "processes" | "folders" | "listeners" | "git"> & {
  platform: string;
  /** How long a program takes, by its name, in milliseconds. */
  slow: Record<string, number>;
  /** The programs a spawn of which fails, by name, and with which code. */
  fails: Record<string, string>;
  /** A command's answer, the error it fails with, or what answers its args. */
  sources: Record<string, unknown>;
  /** The signal that ends a process, by pid: TERM ends any other, KILL every one but `never`. */
  dies?: Record<number, "TERM" | "KILL" | "never">;
};

export const SOURCES = {
  runs: "desk.agents.runs",
  terminals: "endue.terminal.sessions",
  containers: "endue.docker-studio.containers",
};

export const computer = (from: Fixture = macos, more: Partial<Computer> = {}): Computer => ({
  ...{ platform: from.platform, processes: from.processes, folders: from.folders },
  ...{ listeners: from.listeners, git: from.git, slow: {}, fails: {} },
  ...more,
  sources: {
    [SOURCES.runs]: { runs: from.feeds.runs },
    [SOURCES.terminals]: from.feeds.terminals,
    [SOURCES.containers]: from.feeds.containers,
    ...more.sources,
  },
});

/** A process and what it listens on, as macOS's programs write them. */
export function listening(
  pid: number,
  ports: number[],
  { command = "node server.js", started = "Sun Nov 29 08:00:00 2026", ppid = 1, folder = "" } = {},
) {
  return {
    processes: `${pid} ${ppid} ${pid} 0 ?? person ${started} 0.1 2048 ${command}\n`,
    listeners: `p${pid}\n${ports.map((port) => `f3\ntIPv4\nn127.0.0.1:${port}\n`).join("")}`,
    folders: `p${pid}\nfcwd\nn${folder || "/Users/person/work/app"}\n`,
  };
}

/** A process that listens on nothing. */
export const alone = (pid: number, options: Parameters<typeof listening>[2] = {}) => ({
  ...listening(pid, [], options),
  ...{ listeners: "", folders: "" },
});

/** The macOS fixture's computer with more processes that listen. */
export function withMore(...more: ReturnType<typeof listening>[]): Computer {
  const all = (key: "processes" | "listeners" | "folders") =>
    macos[key] + more.map((one) => one[key]).join("");
  return computer(macos, {
    ...{ processes: all("processes"), listeners: all("listeners"), folders: all("folders") },
  });
}

/** A Mac with `total` processes, the first `count` of which listen. */
export function crowd(count: number, total = count): Computer {
  const all = Array.from({ length: total }, (_, at) => listening(1000 + at, [3000 + at]));
  const text = (key: "processes" | "listeners" | "folders", rows = all) =>
    rows.map((one) => one[key]).join("");
  return computer(macos, {
    processes: text("processes"),
    listeners: text("listeners", all.slice(0, count)),
    folders: text("folders", all.slice(0, count)),
  });
}

/** A clock whose timers run only when the test moves it. */
function fakeClock(start: number) {
  let now = start;
  let next = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    setTimeout(fn: () => void, ms: number) {
      timers.set(next, { at: now + ms, fn });
      return next++;
    },
    clearTimeout(id: number) {
      timers.delete(id);
    },
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = Math.max(now, due[1].at);
        due[1].fn();
      }
      now = end;
    },
    pending: () => timers.size,
  };
}

/** A canvas's 2D context that only writes down what is drawn. */
function recorder() {
  const calls: Array<[name: string, ...args: unknown[]]> = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get(target, name: string) {
      if (name in target) return target[name];
      return (...args: unknown[]) => {
        calls.push([name, ...args]);
        return name === "measureText" ? { width: String(args[0]).length * 6 } : undefined;
      };
    },
  });
  const count = (name: string) => calls.filter(([called]) => called === name).length;
  return { context, calls, count, paints: () => count("clearRect") };
}

type Options = {
  computer?: Computer;
  hidden?: boolean;
  language?: string;
  /** The theme's slow motion in milliseconds: 0 is reduced motion. */
  motion?: number;
  settings?: Record<string, unknown>;
  /** What the person answers when a permission is asked for. */
  grants?: boolean;
};

/** A window 900 by 600: jsdom lays nothing out. */
const size = (width: number, height: number) => {
  for (const [name, value] of Object.entries({ clientWidth: width, clientHeight: height }))
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => value });
};

export async function mount(options: Options = {}) {
  const html = readFileSync(join(app, "ui/index.html"), "utf8");
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
  const root = document.documentElement;
  const motion = options.motion ?? 0;
  root.dataset.motion = motion === 0 ? "reduce" : "full";
  root.style.setProperty("--desk-motion-slow", `${motion}ms`);
  size(900, 600);

  const clock = fakeClock(START);
  const machine = options.computer ?? computer();
  const settings: Record<string, unknown> = { ...options.settings };
  const spawned: Array<{ read: string; at: number }> = [];
  const asked: Array<{ id: string; at: number; args?: unknown }> = [];
  const requests: Array<Record<string, unknown>> = [];
  const logs: Array<{ level: string; message: string; fields?: unknown }> = [];
  const killed: string[] = [];
  const signals: Array<{ signal: string; pids: number[]; at: number }> = [];
  let kept: unknown;
  const handlers = new Map<string, (args: unknown, from?: unknown) => unknown>();
  const events = new Set<(event: { event: string; data: unknown }) => void>();
  const changes = new Set<(setting: { key: string; value: unknown }) => void>();
  const paint = recorder();
  let next = 0;
  let shown = 0;
  let visible = !options.hidden;
  let granted = options.grants ?? true;

  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => (visible ? "visible" : "hidden"),
  });

  /** What one program of the fixture's computer answers, and what to call the read. */
  function program(command: string, args: string[]) {
    const name = command.slice(command.lastIndexOf("/") + 1);
    if (name === "ps") return [name, machine.processes];
    if (name === "kill") return [`kill ${args.join(" ")}`, ""];
    if (name === "xcode-select") return [name, macos.tools];
    if (name === "git") return [`git ${args[1]}`, machine.git[args[1] ?? ""] ?? ""];
    if (name === "pwdx" || args.includes("cwd")) return [`${name} folders`, machine.folders];
    return [`${name} listeners`, machine.listeners];
  }

  /** What `kill -s SIGNAL pid…` does to the fixture's computer. */
  function signal([, name = "", ...pids]: string[]) {
    signals.push({ signal: name, pids: pids.map(Number), at: clock.now() });
    for (const pid of pids.map(Number)) {
      const needs = machine.dies?.[pid] ?? "TERM";
      if (needs !== "never" && (name === "KILL" || needs === "TERM")) end(machine, pid);
    }
  }

  const emit = (event: string, data: unknown) => {
    for (const heard of [...events]) heard({ event, data });
  };

  // biome-ignore lint/suspicious/noExplicitAny: the bridge's parameters, one shape per method.
  async function call(method: string, params: any): Promise<unknown> {
    if (method === "perm.request") {
      requests.push(params);
      if (granted) machine.fails = {};
      return { granted };
    }
    if (method === "proc.kill") {
      killed.push(params.procId);
      return {};
    }
    if (method !== "proc.spawn") throw new Error(`the test's bridge has no ${method}`);
    const { command, args, scope } = params;
    const name = command.slice(command.lastIndexOf("/") + 1);
    if (scope?.permission !== "proc:spawn" || scope.commands.join() !== command)
      throw Object.assign(new Error("scope"), { code: "permission_denied" });
    const [read = "", text = ""] = program(command, args);
    spawned.push({ read, at: clock.now() });
    const code = machine.fails[name];
    if (code) throw Object.assign(new Error(`${command}: ${code}`), { code });
    if (name === "kill") signal(args);
    next += 1;
    const procId = `p${next}`;
    const end = () => {
      emit("proc.output", { procId, stream: "stdout", encoding: "utf8", data: text });
      emit("proc.exit", { procId, code: text || name === "kill" ? 0 : 1 });
    };
    // A short program's output may arrive before its spawn answers.
    if (machine.slow[name]) clock.setTimeout(end, machine.slow[name]);
    else end();
    return { procId };
  }

  const frames = new Map<number, () => void>();
  let frame = 0;

  const ctx = {
    bridge: {
      call,
      onEvent(heard: (event: { event: string; data: unknown }) => void) {
        events.add(heard);
        return () => events.delete(heard);
      },
    },
    commands: {
      on(id: string, handler: (args: unknown, from?: unknown) => unknown) {
        handlers.set(id, handler);
        return () => handlers.delete(id);
      },
      async run(id: string, args?: unknown) {
        asked.push({ id, at: clock.now(), ...(args === undefined ? {} : { args }) });
        const answer = machine.sources[id];
        if (answer instanceof Error) throw answer;
        return typeof answer === "function" ? answer(args) : answer;
      },
    },
    log: {
      async write(level: string, message: string, fields?: unknown) {
        logs.push({ level, message, fields });
      },
    },
    settings: {
      get: async (key: string) => settings[key],
      onChange(heard: (setting: { key: string; value: unknown }) => void) {
        changes.add(heard);
        return () => changes.delete(heard);
      },
    },
    messages: await words(options.language),
    state: {
      get: () => kept,
      set: (value: unknown) => {
        kept = value;
      },
    },
    surface: { show: () => (shown += 1), onUnload: () => () => {}, restored: undefined },
    theme: { on: () => () => {} },
  };
  const started = startPorts(ctx, {
    ...{ doc: document, clock, platform: machine.platform, context: () => paint.context },
    frames: {
      request(fn: () => void) {
        frame += 1;
        frames.set(frame, fn);
        return frame;
      },
      cancel: (id: number) => frames.delete(id),
    },
  });

  const turn = () => new Promise((done) => setImmediate(done));
  /** Let what is under way run to its end, as far as the clock lets it. */
  const settle = async () => {
    for (let at = 0; at < 20; at += 1) await turn();
  };
  /** Let time pass in small steps, and what it starts go on. */
  const pass = async (ms: number, step = 100) => {
    for (let left = ms; left > 0; left -= step) {
      clock.advance(Math.min(step, left));
      await settle();
    }
  };
  const look = (on: boolean) => {
    visible = on;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  await settle();

  return {
    ...{ ...started, clock, computer: machine, paint, logs, requests, killed, settle, pass },
    /** Every signal sent through the signal program, and to which pids. */
    signals,
    /** What the app keeps in its store. */
    kept: () => kept,
    /** Every program that was run, by its name and what it was asked. */
    spawned,
    /** When each sample started: each reads the process table once. */
    samples: () => spawned.filter(({ read }) => read === "ps").map(({ at }) => at - START),
    /** Every source command that was run. */
    asked,
    shown: () => shown,
    hide: () => look(false),
    show: () => look(true),
    grant: (answer: boolean) => {
      granted = answer;
    },
    set(key: string, value: unknown) {
      settings[key] = value;
      for (const heard of changes) heard({ key, value });
    },
    /** Run a command as the palette, an agent or another app does. */
    // biome-ignore lint/suspicious/noExplicitAny: each command answers its own shape.
    invoke: async (id: string, args?: unknown, from?: { caller: string }): Promise<any> => {
      const handler = handlers.get(id);
      if (!handler) throw new Error(`no handler for ${id}`);
      return handler(args, from && { invocationId: "i-1", ...from });
    },
    handlers,
    /** The frames asked for and not yet taken, and how many were ever asked for. */
    waiting: () => frames.size,
    asking: () => frame,
    /** Draw the next frame, 16 ms later. */
    draw() {
      clock.advance(16);
      const due = [...frames.values()];
      frames.clear();
      for (const fn of due) fn();
    },
  };
}

export type Window = Awaited<ReturnType<typeof mount>>;

export const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`nothing is ${selector}`);
  return found;
};
export const $$ = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];

/** A key pressed on an element, as the browser sends it. */
export function press(key: string, on: Element = document.body, more: KeyboardEventInit = {}) {
  on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }));
}

export const view = (name: "radar" | "list" | "stopped") => $(`[data-view="${name}"]`).click();
/** The ports the list's rows show, top to bottom. */
export const listed = () => $$("#rows [data-id]").map((row) => row.dataset.id ?? "");

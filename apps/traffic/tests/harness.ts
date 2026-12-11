// What the tests share: the window on a computer of the fixtures, with a runner and a bridge that write
// down what is asked of them, a folder in memory, and a clock and a page only the test moves.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { messagesFor } from "../../../packages/app-sdk/src/messages";
import { createLook } from "../ui/look.js";
import { createModel } from "../ui/model.js";
import { startTraffic } from "../ui/start.js";
import { createDisk, type Disk, failure } from "./disk";
import { macos, START, TIMES } from "./fixtures";

export { createDisk, type Disk, JOURNAL, PLACES } from "./disk";

export const app = join(import.meta.dirname, "..");
export const json = (path: string) => JSON.parse(readFileSync(join(app, path), "utf8"));
export const SOURCES = { runs: "desk.agents.runs", terminals: "endue.terminal.sessions" };

/** The words of one of the app's catalogs. */
export async function words(language = "en") {
  const messages = messagesFor({ language, folder: "messages", load: async (path) => json(path) });
  await messages.ready;
  return messages;
}

/** What a computer's programs and the two commands answer. A test may change it between looks. */
export type Computer = {
  platform: string;
  connections: string;
  /** What the connections' program complains of, and the code it ends with. */
  complaints: string;
  code: number;
  processes: string;
  ps: number;
  /** How long a program takes, by its name, in milliseconds. */
  slow: Record<string, number>;
  /** The programs a spawn of which fails, by path or name, and with which code. */
  fails: Record<string, string>;
  /** A command's answer, or the error it fails with. */
  sources: Record<string, unknown>;
};

export const computer = (from = macos, more: Partial<Computer> = {}): Computer => ({
  ...{ platform: from.platform, connections: from.looks[0] ?? "", complaints: "", code: 0 },
  ...{ processes: from.processes, ps: from.ps, slow: {}, fails: {} },
  ...more,
  sources: {
    [SOURCES.runs]: { runs: from.runs },
    [SOURCES.terminals]: from.terminals,
    ...more.sources,
  },
});

/** The three looks at a computer, as the model makes them of what its programs wrote. */
export async function threeLooks(from = macos) {
  let at = 0;
  const run = async ({ program }: { program: string }) => ({
    ...{ text: program.endsWith("/ps") ? from.processes : from.looks[at], complaints: 0, code: 0 },
    pid: from.ps,
  });
  const read = async () => ({ runs: from.runs, terminals: from.terminals });
  const clock = { now: () => TIMES[at] ?? 0, setTimeout: () => 0, clearTimeout: () => {} };
  const look = createLook({
    ...{ run: run as never, sources: { read }, clock, platform: from.platform, names: () => false },
  });
  if (!look) throw new Error(`no reader for ${from.platform}`);
  const model = createModel();
  const looks = [];
  for (; at < TIMES.length; at += 1)
    looks.push(model.take(await look(new AbortController().signal)));
  return looks;
}

/** A clock whose timers run only when the test moves it. */
export function fakeClock(start = START) {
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

type Options = {
  computer?: Computer;
  disk?: Disk;
  hidden?: boolean;
  language?: string;
  settings?: Record<string, unknown>;
  /** What the person answers when a permission is asked for. */
  grants?: boolean;
  watching?: () => boolean;
  /** What the app's store holds when it starts. */
  store?: Record<string, unknown>;
  /** What the open dialog answers. */
  dialog?: () => { cancelled: boolean; paths: string[] };
  /** What a server answers a fetch. */
  // biome-ignore lint/suspicious/noExplicitAny: net.fetch's parameters.
  web?: (params: any) => unknown;
};

export async function mount(options: Options = {}) {
  const html = readFileSync(join(app, "ui/index.html"), "utf8");
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;

  const clock = fakeClock();
  const machine = options.computer ?? computer();
  const disk = options.disk ?? createDisk();
  const settings: Record<string, unknown> = { ...options.settings };
  /** Every call of the bridge, by its method. */
  const calls: string[] = [];
  /** Every call with its parameters. */
  const asked: Array<{ method: string; params: unknown }> = [];
  const store = new Map<string, unknown>(Object.entries(options.store ?? {}));
  const spawned: Array<{ program: string; args: string[]; at: number }> = [];
  const requests: Array<Record<string, unknown>> = [];
  const killed: string[] = [];
  const handlers = new Map<string, (args: unknown) => unknown>();
  const events = new Set<(event: { event: string; data: unknown }) => void>();
  const changes = new Set<(setting: { key: string; value: unknown }) => void>();
  const unload = new Set<() => unknown>();
  let next = 0;
  let shown = 0;
  let visible = !options.hidden;
  let granted = options.grants ?? true;

  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => (visible ? "visible" : "hidden"),
  });

  const emit = (event: string, data: unknown) => {
    for (const heard of [...events]) heard({ event, data });
  };

  // biome-ignore lint/suspicious/noExplicitAny: the bridge's parameters, one shape per method.
  function spawn({ command, args, scope }: any) {
    if (scope?.permission !== "proc:spawn" || scope.commands.join() !== command)
      throw failure("permission_denied");
    const name = command.slice(command.lastIndexOf("/") + 1);
    spawned.push({ program: command, args, at: clock.now() });
    const refused = machine.fails[command] ?? machine.fails[name];
    if (refused) throw failure(refused);
    next += 1;
    const procId = `p${next}`;
    const listed = name === "ps";
    // A lookup prints a name where it found one.
    const named = !args.includes("-n") || args.includes("-r");
    const table = named
      ? machine.connections.replaceAll("192.0.2.10:", "api.example.com:")
      : machine.connections;
    const end = () => {
      const write = (stream: string, data: string) =>
        emit("proc.output", { procId, stream, encoding: "utf8", data });
      write("stdout", listed ? machine.processes : table);
      if (!listed && machine.complaints) write("stderr", machine.complaints);
      emit("proc.exit", { procId, code: listed ? 0 : machine.code });
    };
    // A short program's output may arrive before its spawn answers.
    if (machine.slow[name]) clock.setTimeout(end, machine.slow[name]);
    else end();
    return { procId, pid: listed ? machine.ps : 4000 + next };
  }

  // biome-ignore lint/suspicious/noExplicitAny: the bridge's parameters, one shape per method.
  async function call(method: string, params: any): Promise<unknown> {
    calls.push(method);
    asked.push({ method, params });
    if (method.startsWith("fs.")) return disk.call(method, params);
    if (method === "store.get")
      return store.has(params.key) ? { value: structuredClone(store.get(params.key)) } : {};
    if (method === "store.set") return void store.set(params.key, structuredClone(params.value));
    if (method === "dialog.open") return options.dialog?.() ?? { cancelled: true, paths: [] };
    if (method === "net.fetch") {
      if (!options.web) throw failure("offline");
      return options.web(params);
    }
    if (method === "proc.spawn") return spawn(params);
    if (method === "proc.kill") return void killed.push(params.procId);
    if (method !== "perm.request") throw new Error(`the test's bridge has no ${method}`);
    requests.push(params);
    if (granted) machine.fails = {};
    return { granted };
  }

  const ctx = {
    bridge: {
      call,
      onEvent(heard: (event: { event: string; data: unknown }) => void) {
        events.add(heard);
        return () => events.delete(heard);
      },
    },
    commands: {
      on(id: string, handler: (args: unknown) => unknown) {
        handlers.set(id, handler);
        return () => handlers.delete(id);
      },
      async run(id: string) {
        const answer = machine.sources[id];
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
    log: { async write() {} },
    settings: {
      get: async (key: string) => settings[key],
      onChange(heard: (setting: { key: string; value: unknown }) => void) {
        changes.add(heard);
        return () => changes.delete(heard);
      },
    },
    messages: await words(options.language),
    surface: {
      show: () => (shown += 1),
      onUnload(keep: () => unknown) {
        unload.add(keep);
        return () => unload.delete(keep);
      },
      restored: undefined,
    },
  };
  const started = startTraffic(ctx, {
    ...{ doc: document, clock, platform: machine.platform, watching: options.watching },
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
    ...{
      ...started,
      clock,
      computer: machine,
      disk,
      calls,
      asked,
      store,
      spawned,
      requests,
      killed,
    },
    ...{ settle, pass, handlers },
    /** When each sample started: each reads the process table once. */
    samples: () =>
      spawned.filter(({ program }) => program.endsWith("/ps")).map(({ at }) => at - START),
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
    invoke: async (id: string, args?: unknown): Promise<any> => {
      const handler = handlers.get(id);
      if (!handler) throw new Error(`no handler for ${id}`);
      return handler(args);
    },
    /** The desk unloads the page. */
    async unload() {
      for (const keep of unload) await keep();
      started.close();
    },
  };
}

export const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`nothing is ${selector}`);
  return found;
};
export const $$ = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];

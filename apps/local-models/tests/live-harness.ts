// What the live tests share: the committed answers, the catalogs, a clock that moves only when the
// test moves it, a page put in and out of sight, and the window's app with its live readings on the
// made-up servers and programs of dev/.
import "./english";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { messagesFor } from "../../../packages/app-sdk/src/messages";
import { startFakeLlm } from "../dev/fake-llm.mjs";
import type { Machine } from "../dev/fake-os.mjs";
import { createApp } from "../ui/app.js";
import { createLive } from "../ui/live/live.js";
import type { Readings } from "../ui/live/reading.js";
import { pageOf } from "../ui/live/sampler.js";
import { type EngineOptions, nodeBridge } from "./node-bridge.js";

const here = import.meta.dirname;
const json = (path: string) => JSON.parse(readFileSync(join(here, "..", path), "utf8"));

/** A committed answer or output, as text. */
export const fixture = (name: string) => readFileSync(join(here, "fixtures/live", name), "utf8");
export const manifest = () => json("app.json");
export const catalog = (language: string): Record<string, string> =>
  json(`messages/${language}.json`);

/** ctx.messages over the app's own catalogs. */
export async function words(language = "en") {
  const messages = messagesFor({ language, folder: "messages", load: async (path) => json(path) });
  await messages.ready;
  return messages;
}

/** A clock whose timers run only when the test moves it. */
export function fakeClock(start = Date.UTC(2026, 10, 29, 9)) {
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
  /** The made-up servers that answer; none, and no model is loaded. */
  servers?: ("ollama" | "llama")[];
  surface?: "main" | "dock";
  /** `endue.local-models.sample` as the core gives it. */
  seconds?: unknown;
  machine?: Partial<Machine>;
  asks?: boolean;
  tokenMs?: number;
  /** This computer's memory, in bytes. */
  memory?: number;
  /** The made-up llama-server; `false` is one that is not installed. */
  llama?: EngineOptions | false;
  /** Puts the files under the home folder that are there when the app starts. */
  files?: (home: string) => void;
};

export async function mountLive(options: Options = {}) {
  const fake = await startFakeLlm({ tokenMs: options.tokenMs ?? 1 });
  const ports = { ollama: [11434, fake.ollamaPort], llama: [8080, fake.openaiPort] } as const;
  const bridge = nodeBridge({
    remap: new Map((options.servers ?? ["ollama", "llama"]).map((name) => ports[name])),
    machine: options.machine ?? {},
    asks: options.asks,
    memory: options.memory,
    engine: options.llama !== false,
    llama: options.llama || undefined,
  });
  options.files?.(bridge.root);
  const clock = fakeClock();
  /** When each sample started: each reads the computer's memory counters once. */
  const starts: number[] = [];
  const call = bridge.call;
  bridge.call = (method, params) => {
    if (method === "proc.spawn" && params.command === "/usr/sbin/sysctl") starts.push(clock.now());
    return call(method, params);
  };
  const doc = Object.assign(new EventTarget(), {
    visibilityState: "visible" as DocumentVisibilityState,
  });
  let seconds = options.seconds;
  const heard = new Set<(setting: { key: string; value: unknown }) => void>();
  const app = createApp(bridge, { storeDelayMs: 0, autoTitle: false });
  const live = createLive(app, {
    clock,
    page: pageOf(doc),
    platform: "mac",
    surface: options.surface ?? "main",
    messages: await words(),
    settings: {
      get: async (key: string) => (key === "sample" ? seconds : undefined),
      onChange: (fn: (setting: { key: string; value: unknown }) => void) => {
        heard.add(fn);
        return () => heard.delete(fn);
      },
    },
  });
  await app.start();

  /** Let the sample in flight, if any, run to its end. */
  const settle = async () => {
    while (live.busy()) await new Promise((done) => setImmediate(done));
  };

  return {
    app,
    bridge,
    clock,
    fake,
    live,
    starts,
    settle,
    /** Start the readings, as the window does once it is ready. */
    async begin() {
      await live.start();
      await settle();
    },
    /** Move the clock on in steps, each sample that starts running to its end. */
    async pass(ms: number, step = 250) {
      for (let left = ms; left > 0; left -= step) {
        clock.advance(Math.min(step, left));
        await settle();
      }
    },
    see(state: DocumentVisibilityState) {
      doc.visibilityState = state;
      doc.dispatchEvent(new Event("visibilitychange"));
    },
    set(value: unknown) {
      seconds = value;
      for (const fn of heard) fn({ key: "sample", value });
    },
    spawns: (command?: string) =>
      bridge.calls.filter(
        (c) => c.method === "proc.spawn" && (!command || c.params.command === command),
      ),
    /** The newest readings of the model whose key ends so. */
    readings(key: string): Readings {
      const found = live.latest()?.models.find((m) => m.key.endsWith(key));
      if (!found) throw new Error(`no readings of ${key}`);
      return found.readings;
    },
    /** Ask the made-up llama.cpp server for an answer the way another app does. */
    async foreign(model: string) {
      const response = await fetch(`http://127.0.0.1:${fake.openaiPort}/v1/chat/completions`, {
        method: "POST",
        body: JSON.stringify({
          model,
          stream: true,
          messages: [{ role: "user", content: "Write a Python function to dedupe lines" }],
        }),
      });
      const reader = response.body?.getReader();
      if (!reader) throw new Error("no answer");
      await reader.read();
      return reader;
    },
    async close() {
      live.close();
      bridge.close();
      await fake.close();
    },
  };
}

export type Mounted = Awaited<ReturnType<typeof mountLive>>;

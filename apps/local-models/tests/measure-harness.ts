// What the Measure tests share: model files of the library, the window's app with its readings and
// Measure on the made-up engine and programs of dev/, and a clock that the engine alone moves: a load
// takes LOAD_MS and the first token of an answer FIRST_MS, so that two runs take the same time.
import "./english";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { LoadConfig } from "../ui/engine.js";
import type { LocalModel } from "../ui/library.js";
import { createMeasure } from "../ui/measure/measure.js";
import { fixture, mountLive, words } from "./live-harness.js";
import { type File, putFile, QWEN } from "./model-files.js";
import type { EngineOptions } from "./node-bridge.js";

export { GB, pathOf, QWEN } from "./model-files.js";

export const GIB = 1024 ** 3;
export const LOAD_MS = 1500;
export const FIRST_MS = 120;
/** What the made-up engine's timings say, in tokens a second. */
export const SPEEDS = { prompt: 351.5, generation: 44.6 };
export const FOLDER = ".endue/local-models/measurements";

/** What /usr/sbin/sysctl prints at a level of memory pressure: 1 normal, 2 warning, 4 critical. */
export const sysctl = (level: 1 | 2 | 4, freePages = 20000) =>
  fixture("sysctl.txt")
    .replace(/(pressure_level: )\d/, `$1${level}`)
    .replace(/(page_free_count: )\d+/, `$1${freePages}`);

type Options = {
  files?: File[];
  memory?: number;
  llama?: EngineOptions | false;
  asks?: boolean;
  outputs?: Record<string, string | null>;
  servers?: ("ollama" | "llama")[];
  show?: () => void;
};

export async function mountMeasure(options: Options = {}) {
  const files = options.files ?? [QWEN];
  /** The bodies of the chat requests, in the order the engine got them. */
  const chats: { messages: { content: string }[]; [field: string]: unknown }[] = [];
  const hooks = options.llama || {};
  const mounted = await mountLive({
    servers: options.servers ?? [],
    memory: options.memory ?? 24 * GIB,
    asks: options.asks,
    machine: {
      outputs: {
        "/usr/sbin/sysctl": sysctl(1),
        "/usr/bin/pmset -g batt": "Now drawing from 'AC Power'\n",
        ...options.outputs,
      },
    },
    files: (home) => {
      for (const file of files) putFile(home, file);
    },
    llama: options.llama !== false && {
      ...hooks,
      // Both read as they are needed, so a test can change them between two runs.
      speeds: (n) => hooks.speeds?.(n) ?? SPEEDS,
      get rss() {
        return hooks.rss;
      },
      onReady() {
        mounted.clock.advance(LOAD_MS);
        hooks.onReady?.();
      },
      async onChat(n, body) {
        chats.push(body);
        await hooks.onChat?.(n, body);
        mounted.clock.advance(FIRST_MS);
      },
    },
  });
  const { bridge, clock, live } = mounted;
  const measure = createMeasure(mounted.app, {
    live,
    clock,
    messages: await words(),
    show: options.show,
  });
  const app = Object.assign(mounted.app, { live, measure });
  await measure.start();

  const file = (name = files[0]?.name) => {
    const found = app.S.get().local.find((m: LocalModel) => m.name === name);
    if (!found) throw new Error(`no file ${name}`);
    return found;
  };

  return {
    ...mounted,
    app,
    measure,
    chats,
    hooks,
    file,
    /** The load settings of the file, changed by `patch`. */
    config: (patch: Partial<LoadConfig> = {}, name?: string): LoadConfig => ({
      ...app.local.configFor(file(name)),
      ...patch,
    }),
    /** Measure to the end and answer the record. */
    async run(config?: LoadConfig, name?: string) {
      const result = await measure.run(file(name), config);
      if (!result) throw new Error("nothing was measured");
      return result.record;
    },
    /** How many llama-servers run. */
    engines: () => bridge.running().filter((command) => command === "llama-server").length,
    /** The files under measurements/, by name. */
    kept() {
      const folder = join(bridge.root, FOLDER);
      const names = existsSync(folder) ? readdirSync(folder).sort() : [];
      return Object.fromEntries(
        names.map((name) => [name, JSON.parse(readFileSync(join(folder, name), "utf8"))]),
      );
    },
    async close() {
      await measure.close();
      await mounted.close();
    },
  };
}

export type Measuring = Awaited<ReturnType<typeof mountMeasure>>;

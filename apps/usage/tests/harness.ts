// What the tests share: Usage mounted on the SDK's test host, its desk commands answering the
// fixtures and writing down what they were asked, vitest's fake timers as the clock and the frames,
// and a page the test hides and shows.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { vi } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import type { AppManifest, Language, MessageCatalog } from "../../../packages/bridge/src/index";
import { startUsage } from "../ui/start.js";
import type { Channel } from "../ui/strip.js";
import { ACCOUNTS, AGENTS, LIMITS, NOW, PLAN, usageAnswer } from "./fixtures";

export const app = join(import.meta.dirname, "..");
// biome-ignore lint/suspicious/noExplicitAny: a JSON file of the app's.
export const json = (path: string): any => JSON.parse(readFileSync(join(app, path), "utf8"));
export const manifest = (): AppManifest => json("app.json");
const LANGUAGES = ["en", "ko", "ja", "zh", "fr", "de"] as const;
export const catalogs = Object.fromEntries(
  LANGUAGES.map((language) => [language, json(`messages/${language}.json`)]),
) as Record<Language, MessageCatalog>;

export type Call = { id: string; args: Record<string, unknown> };
type Answer = (args: Record<string, unknown>) => unknown;

/** Channels between the pages of one test, as BroadcastChannel joins the pages of one origin. */
export function channels() {
  const all = new Set<(data: unknown) => void>();
  return (): Channel => {
    let mine: ((data: unknown) => void) | undefined;
    return {
      post(message) {
        for (const fn of [...all]) if (fn !== mine) queueMicrotask(() => fn(message));
      },
      close() {
        if (mine) all.delete(mine);
      },
      listen(fn) {
        if (mine) all.delete(mine);
        mine = fn;
        all.add(fn);
      },
    };
  };
}

export type Options = {
  now?: number;
  limits?: unknown[];
  accounts?: unknown[];
  usage?: Answer;
  plans?: Record<string, unknown>;
  /** Desk commands answered otherwise, or taken away (null). */
  desk?: Record<string, Answer | null>;
  settings?: Record<string, unknown>;
  /** Whether the app holds its declared grants at start; and what the person answers when asked. */
  granted?: boolean;
  answer?: boolean;
  /** The theme's base motion in milliseconds: 0 is reduced motion. */
  motion?: number;
  instance?: string;
  language?: Language;
  hidden?: boolean;
  prices?: unknown;
  channel?: () => Channel;
  /** desk.agents.runs's runs, and desk.agents.list's programs. */
  runs?: unknown[];
  agents?: unknown[];
  /** What the app's store holds at start, by key. */
  store?: Record<string, unknown>;
};

export type Notice = { title: string; body?: string; level?: string; at: number };

/** Let what is under way run, and the clock move by `ms` meanwhile. */
export async function pass(ms = 0, step = 50) {
  for (let left = ms; left > 0; left -= step)
    await vi.advanceTimersByTimeAsync(Math.min(step, left));
  for (let n = 0; n < 8; n += 1) await vi.advanceTimersByTimeAsync(0);
}

export async function mount(o: Options = {}) {
  vi.useFakeTimers({
    toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  vi.setSystemTime(o.now ?? NOW);
  const html = readFileSync(join(app, "ui/index.html"), "utf8");
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
  let visible = !o.hidden;
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => (visible ? "visible" : "hidden"),
  });

  const calls: Call[] = [];
  const windows = new Map<string, Record<string, unknown>>();
  let limits = o.limits ?? LIMITS;
  const notices: Notice[] = [];
  const store = new Map(Object.entries(o.store ?? {}));
  let next = 0;
  const answers: Record<string, Answer> = {
    "desk.agents.accounts": () => ({ accounts: o.accounts ?? ACCOUNTS }),
    "desk.agents.limits": (args) => ({
      limits: limits.filter(
        // biome-ignore lint/suspicious/noExplicitAny: an account's limits.
        (one: any) =>
          (!args.agent || one.agent === args.agent) &&
          (!args.account || one.account === args.account),
      ),
    }),
    "desk.agents.usage": o.usage ?? ((args) => usageAnswer(args as never)),
    "desk.agents.reporter": (args) =>
      o.plans?.[String(args.account)] ??
      (args.agent === "claude" ? PLAN : { supported: false, installed: false }),
    "desk.agents.runs": () => ({ runs: o.runs ?? [] }),
    "desk.agents.list": () => ({ agents: o.agents ?? AGENTS }),
    "desk.agents.reporter-install": () => ({ installed: true, path: PLAN.path }),
    "desk.agents.reporter-remove": () => ({ installed: false }),
    "desk.apps.open": () => {
      next += 1;
      const window = `endue.usage#${next}`;
      windows.set(window, { id: window, app: "endue.usage", x: 40, y: 40 });
      return { window };
    },
    "desk.windows.list": () => ({ windows: [...windows.values()] }),
    "desk.windows.float": () => ({}),
    "desk.windows.pin": () => ({}),
    "desk.windows.resize": () => ({}),
    "desk.windows.close": (args) => {
      windows.delete(String(args.window));
      return {};
    },
  };
  for (const [id, answer] of Object.entries(o.desk ?? {})) {
    if (answer === null) delete answers[id];
    else answers[id] = answer;
  }
  const commands = Object.fromEntries(
    Object.entries(answers).map(([id, answer]) => [
      id,
      (args: unknown) => {
        calls.push({ id, args: args as Record<string, unknown> });
        return answer(args as Record<string, unknown>);
      },
    ]),
  );

  const declared = manifest().permissions ?? [];
  const host: TestHost = createTestHost({
    appId: "endue.usage",
    ...(o.instance ? { instance: o.instance } : {}),
    ...(o.language ? { language: o.language } : {}),
    messages: { folder: "messages", catalogs },
    commands,
    manifestCommands: manifest().contributes?.commands ?? [],
    settings: o.settings,
    grants: o.granted === false ? [] : declared,
    callers: { "agent:eris": [{ permission: "cmd:invoke", ids: ["endue.usage.*"] }] },
    prompt: () => o.answer ?? true,
    // ui.notify and the app's own store, which the stub's copy of the core does not serve.
    handlers: {
      "ui.notify": (params: { title: string; body?: string; level?: string }) => {
        notices.push({ ...params, at: Date.now() });
        delete (notices.at(-1) as { scope?: unknown }).scope;
        return { notificationId: `n-${notices.length}` };
      },
      "store.get": ({ key }: { key: string }) => (store.has(key) ? { value: store.get(key) } : {}),
      "store.set": ({ key, value }: { key: string; value: unknown }) => {
        store.set(key, structuredClone(value));
        return {};
      },
    } as never,
    // The stub checks no grant on cmd.invoke: a person who says no is a core that refuses it.
    ...(o.granted === false && o.answer === false
      ? { refuse: { "cmd.invoke": "permission_denied" } }
      : {}),
  });
  const motion = o.motion ?? 0;
  host.theme({
    ...{ scheme: "dark", contrast: "normal", reducedMotion: motion === 0 },
    variables: { "--desk-motion-base": `${motion}ms` },
  });

  let started: Awaited<ReturnType<typeof startUsage>> | undefined;
  defineUiApp(
    {
      async mount(ctx) {
        await ctx.messages.ready;
        started = await startUsage(ctx, {
          doc: document,
          clock: {
            now: () => Date.now(),
            setTimeout: (fn, ms) => setTimeout(fn, ms),
            clearTimeout: (id) => clearTimeout(id),
          },
          frames: { request: (fn) => setTimeout(fn, 16), cancel: (id) => clearTimeout(id) },
          channel: (o.channel ?? channels())(),
          prices: async () => o.prices ?? { date: "", currency: "USD", models: {} },
        });
      },
    },
    host.transport,
  );
  await pass(o.instance && o.instance !== "endue.usage" ? 2100 : 0);
  await pass();

  const look = (on: boolean) => {
    visible = on;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  /** Deliver a change event, as the core sends it. */
  const emit = (kind: "usage" | "limits" = "limits") =>
    host.emit({
      event: `agents.${kind}.changed`,
      data: { accounts: [{ agent: "claude", account: ACCOUNTS[0].id }] },
    } as never);
  return {
    host,
    calls,
    windows,
    notices,
    store,
    /** What desk.agents.limits answers from now on. */
    limits(next: unknown[]) {
      limits = next;
    },
    started: () => {
      if (!started) throw new Error("Usage did not start");
      return started;
    },
    hide: () => look(false),
    show: () => look(true),
    emit,
    /** Run a command of the app's as an agent would, and its answer. */
    async invoke(id: string, args: Record<string, unknown> = {}) {
      const answer = host.invoke(id, args);
      await pass();
      return answer;
    },
  };
}

export const $ = <T extends Element = HTMLElement>(selector: string) => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
};
export const $$ = <T extends Element = HTMLElement>(selector: string) => [
  ...document.querySelectorAll<T>(selector),
];

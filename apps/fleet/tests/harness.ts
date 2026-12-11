// What the tests share: Fleet's page mounted on the SDK's test host in jsdom, the runs in the stub's
// index, the desk commands Fleet runs answered and written down, the app's store kept in a map,
// the notices it raised and the tones it played, and vitest's fake timers as the clock.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { vi } from "vitest";
import { defineUiApp, fillArgs } from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import type { Item } from "../../../packages/bridge/src/index";
import { defineElements } from "../../../packages/ui/src/elements/index";
import { attentionOf, rowsOf } from "../../../packages/ui/src/universal/index";
import { startFleet } from "../ui/start.js";
import { app, catalogs, manifest, NOW, RUNS, SINCE, view } from "./fixtures";

export * from "./fixtures";

defineElements();

export type Call = { id: string; args: Record<string, unknown> };
export type Notice = {
  id: string;
  title: string;
  body?: string;
  action?: { label: string; command: string; args?: Record<string, unknown> };
};
/** What the desk's window list and the terminal answer. */
export type Desk = { windows: unknown[]; sessions: unknown[] };

/** The desk commands Fleet may run, each answered and written down. */
const DESK = [
  "endue.permissions.review",
  "endue.permissions.deny",
  "endue.permissions.cancel-run",
  "endue.terminal.focus",
  "desk.agents.open",
  "desk.bar.fleet",
  "desk.notify.dismiss",
];

/** Let what is under way run, and the clock move by `ms` meanwhile. */
export async function pass(ms = 0, step = 1000) {
  for (let left = ms; left > 0; left -= step)
    await vi.advanceTimersByTimeAsync(Math.min(step, left));
  for (let n = 0; n < 8; n += 1) await vi.advanceTimersByTimeAsync(0);
}

export type Options = {
  runs?: Item[];
  store?: Record<string, unknown>;
  settings?: Record<string, unknown>;
  language?: "en" | "ko";
  /** Other apps' commands Fleet may run (a facet's source), each answered and written down. */
  answers?: Record<string, (args: Record<string, unknown>) => unknown>;
};

export async function mount(o: Options = {}) {
  vi.useFakeTimers({
    toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  vi.setSystemTime(NOW);
  const html = readFileSync(join(app, "ui/index.html"), "utf8");
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;

  const calls: Call[] = [];
  const notices: Notice[] = [];
  const played: string[] = [];
  const desk: Desk = { windows: [], sessions: [] };
  const page = { focused: false };
  const store = new Map<string, unknown>(Object.entries({ since: SINCE, ...o.store }));
  const commands: Record<string, (args: unknown) => unknown> = Object.fromEntries(
    DESK.map((id) => [
      id,
      (args: unknown) => {
        calls.push({ id, args: (args ?? {}) as Record<string, unknown> });
        return { ok: true };
      },
    ]),
  );
  commands["desk.windows.list"] = () => {
    calls.push({ id: "desk.windows.list", args: {} });
    return { screen: { w: 1280, h: 800 }, windows: desk.windows };
  };
  for (const [id, answer] of Object.entries(o.answers ?? {}))
    commands[id] = (args: unknown) => {
      const given = (args ?? {}) as Record<string, unknown>;
      calls.push({ id, args: given });
      return answer(given);
    };
  commands["endue.terminal.sessions"] = () => {
    calls.push({ id: "endue.terminal.sessions", args: {} });
    return desk.sessions;
  };
  const host: TestHost = createTestHost({
    appId: "desk.fleet",
    messages: { folder: "messages", catalogs },
    commands,
    manifestCommands: manifest().contributes?.commands ?? [],
    settings: o.settings,
    ...(o.language ? { language: o.language } : {}),
    grants: manifest().permissions ?? [],
    handlers: {
      "store.get": ({ key }: { key: string }) => (store.has(key) ? { value: store.get(key) } : {}),
      "store.set": ({ key, value }: { key: string; value: unknown }) => {
        store.set(key, structuredClone(value));
        return {};
      },
      "ui.notify": (notice: Omit<Notice, "id">) => {
        const id = `n-${notices.length + 1}`;
        notices.push({ id, ...notice });
        return { notificationId: id };
      },
    } as never,
  });
  for (const item of o.runs ?? RUNS) host.upsert(item);

  let started: Awaited<ReturnType<typeof startFleet>> | undefined;
  defineUiApp(
    {
      async mount(ctx) {
        await ctx.messages.ready;
        started = await startFleet(ctx, {
          doc: document,
          view: view(),
          lib: { rowsOf, attentionOf, fillArgs },
          clock: {
            now: () => Date.now(),
            setTimeout: (fn, ms) => setTimeout(fn, ms),
            clearTimeout: (id) => clearTimeout(id as number),
          },
          play: (tone) => played.push(tone),
          focused: () => page.focused,
        });
      },
    },
    host.transport,
  );
  await pass();
  if (!started) throw new Error("Fleet did not start");
  const fleet = started;

  const element = () =>
    document.querySelector("desk-universal-view") as HTMLElement & {
      focusEntry(id: string): void;
      setAttribute(name: string, value: string): void;
    };
  const root = () => element().shadowRoot as ShadowRoot;
  /** The cards of Needs you, in order, then the runs under the line. */
  const needs = () =>
    [...root().querySelectorAll(".attention-list:first-child .entry")].map((el) =>
      el.getAttribute("data-key"),
    );
  const rest = () =>
    [...root().querySelectorAll(".attention-rule ~ .attention-list .entry")].map((el) =>
      el.getAttribute("data-key"),
    );
  const card = (id: string) =>
    root().querySelector(`.entry[data-key="${id}"]`) as HTMLElement | null;
  const lines = (id: string) =>
    [...(card(id)?.querySelectorAll(".entry-line-text") ?? [])].map((el) => el.textContent);
  const buttons = (id: string) =>
    [...(card(id)?.querySelectorAll(".entry-action") ?? [])].map((el) => el.textContent);
  const button = (id: string, title: string) =>
    [...(card(id)?.querySelectorAll<HTMLElement>(".entry-action") ?? [])].find(
      (el) => el.textContent === title,
    );
  const dismissed = () =>
    calls.filter((call) => call.id === "desk.notify.dismiss").map((call) => call.args.id);
  /** The notices raised and not withdrawn, as "title: body". */
  const standing = () =>
    notices
      .filter((notice) => !dismissed().includes(notice.id))
      .map((notice) => `${notice.title}: ${notice.body ?? ""}`);
  /** What the agent bar heard last. */
  const told = () => calls.filter((call) => call.id === "desk.bar.fleet").at(-1)?.args;
  const press = (key: string) => {
    const target = (root().activeElement as HTMLElement | null) ?? element();
    const event = new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return {
    host,
    calls,
    notices,
    played,
    desk,
    page,
    dismissed,
    standing,
    /** Click a notice's text, as the desk does. */
    open: (id: string) => host.command("desk.notify.open", { notificationId: id }),
    store,
    fleet,
    element,
    root,
    needs,
    rest,
    card,
    lines,
    buttons,
    button,
    told,
    press,
    async attention() {
      const answer = host.invoke("desk.fleet.attention");
      await pass();
      return answer;
    },
    close() {
      fleet.close();
      vi.useRealTimers();
      document.body.replaceChildren();
    },
  };
}

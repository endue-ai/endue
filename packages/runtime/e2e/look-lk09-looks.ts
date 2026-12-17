// The pages LK-09's look spec opens (look-lk09.spec.ts): each system app's own page on the SDK's
// test host, with the data it needs, and how to reach each of its pages.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { NOW as FLEET_NOW, RUNS, SINCE } from "../../../apps/fleet/tests/fixtures";
import { notebook } from "../../../apps/system-map/tests/reports.js";
import { reports } from "../../../apps/system-map/ui/collect.js";
import { LOCAL, localModels } from "./look-lk09-local";

export const repo = join(import.meta.dirname, "../../..");
export const json = (path: string) => JSON.parse(readFileSync(join(repo, path), "utf8"));
const _text = (path: string) => readFileSync(join(repo, path), "utf8");
export const at = (path: string) => `/@fs${join(repo, path).split("\\").join("/")}`;
const vector = (name: string) => json(`specs/bridge/v0/vectors/valid/${name}.json`).instance;

export type Scheme = "light" | "dark";
export type Step = (page: Page) => Promise<unknown>;
export interface Look {
  /** The app's folder in apps/ and its id. */
  app: string;
  id: string;
  /** JS run in the page's SDK module: it sets `look`, the test host's options (`host` is in scope). */
  setup?: string;
  /** JSON the setup reads as `data`. */
  data?: Record<string, unknown>;
  /** The page, under apps/<app>/. */
  entry?: string;
  /** The clock, for pages that read the time. */
  now?: string;
  /** Shown once the page has its content. */
  ready: string;
  /** Each page of the app: its name, and how to get there from the one before. */
  pages: Array<[string, Step?]>;
  /** A window page opens with a page header: on its first page, or on the page named here; null for none. */
  headerAt?: string | null;
  /** The window, when it is not 962x680. */
  size?: { width: number; height: number };
}

type Host = { invoke(id: string, args?: unknown): Promise<unknown>; emit(e: unknown): void };
const host = (page: Page, act: string, args: unknown) =>
  page.evaluate(
    ([act, args]) => {
      const host = (window as unknown as { __host: Host }).__host;
      return act === "emit" ? host.emit(args) : host.invoke(act, args);
    },
    [act, args] as const,
  );

const click =
  (selector: string): Step =>
  (page) =>
    page.locator(selector).first().click();
const role =
  (name: string): Step =>
  (page) =>
    page.getByRole("button", { name, exact: true }).first().click();

export const LOOKS: Look[] = [
  {
    app: "system",
    id: "endue.system",
    setup: `
    let now = { volume: 50, muted: false, appearance: "light",
      power: { battery: true, charge: 64, charging: false, minutesLeft: 190 },
      outputs: { current: "speakers", devices: [{ id: "speakers", name: "MacBook Pro Speakers" }, { id: "pods", name: "AirPods" }] },
      inputSources: { current: "abc", sources: [{ id: "abc", name: "ABC" }, { id: "ko", name: "2-Set Korean" }] } };
    const radios = { wifi: { on: true, network: "Home" }, bluetooth: { on: true, devices: [{ name: "AirPods", connected: true }, { name: "Magic Keyboard", connected: false }] } };
    look = { handlers: {
      "system.state": (p) => (p.radios ? { ...now, ...radios } : now),
      "system.set": () => now,
      "system.act": () => ({ done: true }),
      "ui.notify": () => ({ notificationId: "n-1" }),
    } };`,
    ready: "#output option",
    pages: [["main"]],
  },
  {
    app: "computer",
    id: "endue.computer",
    setup: `look = {
      settings: { apps: ["com.apple.Safari", "com.apple.TextEdit"] },
      handlers: {
        "computer.permissions.status": () => ({ accessibility: true, screenRecording: false, bundleId: "ai.endue.desktop", stopped: false }),
        "computer.permissions.request": () => ({ granted: false }),
        "computer.permissions.open": () => ({}),
        "computer.stop": () => ({}),
      } };`,
    ready: "#permissions li",
    pages: [["main"]],
  },
  {
    app: "screens",
    id: "endue.screens",
    setup: `const store = new Map([["computers", data.computers]]);
    look = { handlers: {
      "store.get": ({ key }) => (store.has(key) ? { value: store.get(key) } : {}),
      "store.set": ({ key, value }) => { store.set(key, value); return {}; },
      "perm.query": () => ({ grants: [] }),
    } };`,
    data: {
      computers: [
        { id: "m-studio0001", name: "Studio", host: "studio.local", port: 5900, username: "mina" },
        { id: "m-build00002", name: "Build Mac mini", host: "192.0.2.40", port: 5901 },
      ],
    },
    ready: "#computers li",
    pages: [["home"]],
  },
  {
    app: "screens",
    id: "endue.screens",
    setup: `look = { handlers: { "store.get": () => ({}), "store.set": () => ({}), "perm.query": () => ({ grants: [] }) } };`,
    ready: "#empty:not([hidden])",
    pages: [["empty"]],
  },
  {
    app: "memory",
    id: "endue.memory",
    setup: `const { fixture, memoryHandlers } = await import("${at("apps/memory/tests/fixtures.ts")}");
    look = { handlers: data.empty ? memoryHandlers([]) : memoryHandlers(fixture()) };`,
    ready: "#entries > li",
    pages: [["all"], ["facts", (page) => page.getByRole("tab", { name: "Facts" }).click()]],
  },
  {
    app: "astronomy",
    id: "endue.astronomy",
    now: "2026-12-16T09:00:00Z",
    ready: "#chart .target",
    pages: [
      ["orbits", click("#play")],
      ["calendars", click('[data-tab="calendars"]')],
      ["terms", click('[data-tab="terms"]')],
    ],
  },
  {
    app: "fleet",
    id: "desk.fleet",
    now: new Date(FLEET_NOW).toISOString(),
    setup: `const store = new Map([["since", data.since]]);
    look = {
      commands: Object.fromEntries(["endue.permissions.review", "endue.permissions.deny", "endue.permissions.cancel-run",
        "endue.terminal.focus", "desk.agents.open", "desk.bar.fleet"].map((id) => [id, () => ({ ok: true })])),
      handlers: {
        "store.get": ({ key }) => (store.has(key) ? { value: store.get(key) } : {}),
        "store.set": ({ key, value }) => { store.set(key, value); return {}; },
        "ui.notify": () => ({ notificationId: "n-1" }),
      } };
    queueMicrotask(() => { for (const run of data.runs) host.upsert(run); });`,
    data: { runs: RUNS, since: SINCE },
    entry: "ui/index.html",
    ready: '#board desk-universal-view[state="ready"]',
    pages: [["board"], ["detail", (page) => host(page, "desk.fleet.details", { run: "w-old" })]],
    headerAt: "detail",
  },
  {
    app: "computer",
    id: "endue.computer",
    entry: `ui/banner.html#${encodeURIComponent(JSON.stringify({ state: "acting", caller: "agent:eris", agent: "eris", action: "click", app: "Safari" }))}`,
    ready: "#banner:not([hidden])",
    size: { width: 480, height: 52 },
    pages: [["banner"]],
    headerAt: null,
  },
  ...[false, true].map(
    (none): Look => ({
      app: "usage",
      id: "endue.usage",
      now: "2026-11-05T10:00:00Z",
      setup: `const answer = (id) => () => data[id] ?? fail("unsupported");
      look = { state: {}, commands: {
        "desk.agents.accounts": answer("accounts"), "desk.agents.limits": answer("limits"),
        "desk.agents.reporter": answer("reporter"), "desk.agents.runs": () => ({ runs: [] }),
        "desk.agents.list": () => ({ agents: [] }),
        "desk.agents.usage": ({ groupBy }) => data.usage[groupBy] ?? fail("invalid_params"),
      }, handlers: { "store.get": () => ({}), "store.set": () => ({}) } };`,
      data: {
        accounts: none ? { accounts: [] } : vector("agents-accounts-result"),
        limits: vector("agents-limits-result"),
        reporter: vector("agents-reporter-plan-result"),
        usage: Object.fromEntries(
          ["day", "hour", "session", "model", "project"].map((by) => [
            by,
            vector(`agents-usage-${by}-result`),
          ]),
        ),
      },
      ready: none ? "#state:not([hidden])" : "#accounts button.pick",
      pages: [[none ? "none" : "board"]],
      headerAt: none ? null : undefined,
    }),
  ),
  {
    app: "permissions",
    id: "endue.permissions",
    setup: `const grant = (caller, grantId, permission, duration = "session") =>
      ({ caller, grant: { grantId, permission, duration, grantedAt: "2026-10-29T09:00:00Z" } });
    const app = (id, name) => ({ id, status: "ready", enabled: true, builtIn: false, revision: 1,
      manifest: { id, name, version: "0.1.0", kind: "ui", entry: "ui/index.html" } });
    look = { settings: { "approval-cards": true }, handlers: {
      "app.list": () => ({ apps: [app("example.notes", "Notes"), app("example.sheets", "Sheets")] }),
      "events.subscribe": () => ({ subscriptionId: "sub-1" }),
      "perm.list": () => ({ grants: [
        grant("example.notes", "g1", { permission: "fs:read", paths: ["~/Notes/**"] }, "always"),
        grant("example.notes", "g2", { permission: "ui:notify" }),
        grant("example.sheets", "g3", { permission: "fs:write", paths: ["~/Documents/**"] }, "always"),
        grant("agent:mira", "g4", { permission: "cmd:invoke", ids: ["notes.*"] }, "always"),
      ] }),
      "perm.answer": () => ({}), "perm.approve": () => ({}), "perm.revoke": () => ({}),
    } };`,
    ready: "#scrim",
    pages: [
      ["list", (page) => page.evaluate(() => dispatchEvent(new Event("focus")))],
      [
        "prompt",
        async (page) => {
          await page.locator("#grants-close").click();
          await host(page, "emit", {
            event: "perm.prompt",
            data: {
              promptId: "p1",
              caller: "example.notes",
              permission: { permission: "fs:read", paths: ["~/Notes/**"] },
              reason: "To index your notes",
              duration: "session",
            },
          });
        },
      ],
      [
        "approval",
        async (page) => {
          await page.locator('#prompt [data-answer="once"]').click();
          await host(page, "emit", {
            event: "perm.approval",
            data: {
              approvalId: "a1",
              caller: "agent:mira",
              action: "fs.write",
              permission: { permission: "fs:write", paths: ["~/Notes/**"] },
              target: "~/Notes/a.md",
              preview: {
                kind: "diff",
                text: "--- ~/Notes/a.md\n+++ ~/Notes/a.md\n@@ -1,2 +1,2 @@\n # Today\n-Buy milk\n+Buy oat milk\n",
              },
              size: 21,
              task: "t3",
            },
          });
        },
      ],
    ],
    headerAt: "list",
  },
  {
    app: "network",
    id: "endue.network",
    setup: `const home = await import("${at("apps/network/dev/home.js")}");
    const id = "gw-000aeb010203";
    const store = new Map([
      ["networks", { [id]: { cidr: "192.168.0.0/24", first: home.kept.log[0].at, admin: true } }],
      ["devices." + id, home.kept.devices], ["log." + id, home.kept.log]]);
    const run = (command, args) => {
      const ip = args.at(-1) ?? "";
      if (command.endsWith("/route")) return { code: 0, out: home.route() };
      if (command.endsWith("/ifconfig")) return { code: 0, out: home.ifconfig() };
      if (command.endsWith("/arp")) return { code: 0, out: home.arp() };
      if (command.endsWith("/ping")) return home.ping(ip);
      if (command.endsWith("/dig")) return home.dig(args[1]);
      if (command.endsWith("/system_profiler")) return { code: 0, out: home.wifi(true) };
      return { code: 1, out: "" };
    };
    let procs = 0;
    look = { handlers: {
      "store.get": ({ key }) => (store.has(key) ? { value: structuredClone(store.get(key)) } : {}),
      "store.set": ({ key, value }) => { store.set(key, structuredClone(value)); return {}; },
      "perm.request": () => ({ granted: true }),
      "ui.notify": () => ({ notificationId: "n" }),
      "proc.spawn": ({ command, args }) => {
        const procId = "p" + procs++;
        const { code, out } = run(command, args);
        setTimeout(() => host.emit({ event: "proc.output", data: { procId, stream: "stdout", data: out, encoding: "utf8" } }), 2);
        setTimeout(() => host.emit({ event: "proc.exit", data: { procId, code } }), 4);
        return { procId };
      },
      "net.connect": async ({ host: ip, port }) => {
        if (home.isOpen(ip, port)) return { socketId: ip + ":" + port };
        fail("io_error");
      },
      "net.close": () => ({}),
    } };`,
    ready: '[data-act="device"]',
    pages: [
      ["map", (page) => expect(page.locator("#busy")).toBeHidden()],
      ["device", click('[data-act="device"]')],
      ["checkup", click('[data-act="tab"][data-tab="checkup"]')],
      ["channels", click('[data-act="tab"][data-tab="channels"]')],
      ["log", click('[data-act="tab"][data-tab="log"]')],
    ],
  },
  {
    app: "system-map",
    id: "endue.system-map",
    setup: `const print = (argv) => {
      const [key] = Object.entries(data.reports).find(([, it]) => it.join() === argv.join()) ?? [];
      return key ? data.notebook[key] : data.notebook.files["field-notes"];
    };
    let next = 0;
    look = { handlers: {
      "perm.query": () => ({ grants: [{ duration: "always" }] }),
      "perm.request": () => ({ granted: true }),
      "proc.kill": () => ({}),
      "proc.spawn": ({ command, args }) => {
        const procId = String(++next);
        const out = print([command, ...args]);
        queueMicrotask(() => {
          host.emit({ event: "proc.output", data: { procId, stream: "stdout", encoding: "utf8", data: out } });
          host.emit({ event: "proc.exit", data: { procId, code: 0 } });
        });
        return { procId };
      },
    } };`,
    data: { reports, notebook },
    ready: "#hierarchy button",
    pages: [["list"], ["map", role("Map")], ["spatial", role("3D map")]],
  },
  ...(["main", "dock"] as const).map(
    (window): Look => ({
      app: "local-models",
      id: "endue.local-models",
      setup: LOCAL,
      data: { ...localModels, instance: window === "dock" ? "endue.local-models@2" : undefined },
      ready: window === "dock" ? ".lm-dock-row" : ".lm-rail-btn",
      pages:
        window === "dock"
          ? [["dock"]]
          : [
              ["chat"],
              ["models", role("My models")],
              ["discover", role("Discover")],
              ["inside", role("Inside the model")],
            ],
      headerAt: window === "dock" ? null : "models",
    }),
  ),
];

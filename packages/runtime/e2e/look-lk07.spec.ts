// The developer tools as they read (LK-07, #1471): every app of the batch on its own page with
// what it shows, in light and dark at 962x680. Each opens with its header (`.desk-header`, or a
// tool's `.desk-bar` with its title) that draws no SVG of its own, reads at 14px, holds at 360 px
// wide, and leaves a picture of each page. The apps run on the SDK's test host, which answers their
// bridge from here: git on a made-up repository, docker on Docker Studio's seeded engine, the rest
// on their own tests' fixtures. The terminal and Database run on their fixture pages.
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type FrameLocator, type Page, test } from "@playwright/test";
import { seedShop } from "../../../apps/api-studio/dev/seed.mjs";
import { macos as owners } from "../../../apps/owners/tests/fixtures";
import { macos as traffic } from "../../../apps/traffic/tests/fixtures";
import { DEFAULT_THEME_SETTINGS, resolveTheme } from "../src/theme";
import {
  ADB,
  bytes,
  type Call,
  disk,
  engine,
  FEEDS,
  FS,
  gitIn,
  inspected,
  JSON_FILE,
  mac,
  PNG,
  places,
  placesFile,
  placesPath,
  visit,
} from "./look-lk07-hosts";
import { holds, reads, sdk } from "./look-lk07-page";

const repo = join(import.meta.dirname, "../../..");
const read = (path: string) => fs.readFileSync(join(repo, path), "utf8");
const { themes } = JSON.parse(read("apps/theme/app.json")).contributes;
type Scheme = "dark" | "light";
const SCHEMES = ["light", "dark"] as const;
const themeOf = (scheme: Scheme) =>
  resolveTheme(
    themes,
    { ...DEFAULT_THEME_SETTINGS, scheme },
    { dark: scheme === "dark", highContrast: false, reducedMotion: true },
  );
const WIDE = { width: 962, height: 680 };
test.use({ viewport: WIDE, deviceScaleFactor: 1, timezoneId: "UTC", locale: "en-US" });
test.setTimeout(180_000);

/** One page of an app: the state it opens with, then what shows it, then what to wait for. */
type View = { state?: () => unknown; go?: (page: Page) => Promise<unknown>; shows: string };
interface Look {
  id: string;
  folder: string;
  methods?: string[];
  call: Call;
  /** The desk's commands the app may run, answered by `call` as `cmd:<id>`. */
  commands?: string[];
  /** What the app's store holds at start. */
  store?: () => Record<string, unknown>;
  /** What the page needs before it loads: a platform, a clock. */
  init?: (page: Page) => Promise<unknown>;
  views: Record<string, View>;
}
const failure = (code: string) => Object.assign(new Error(code), { code });
const HOST =
  "proc.spawn proc.write proc.kill proc.resize proc.signal store.get store.set store.delete";
const ASKED = "perm.request ui.notify";

/** Open `look`'s page `view` in `scheme` and wait for what it shows. */
async function open(page: Page, look: Look, view: View, scheme: Scheme) {
  const store = new Map<string, unknown>(Object.entries(look.store?.() ?? {}));
  await page.exposeFunction("__lkCall", async (method: string, params: Record<string, unknown>) => {
    try {
      const key = `${params.key}`;
      if (method === "store.get")
        return { result: store.has(key) ? { value: store.get(key) } : {} };
      if (method === "store.set") return { result: store.set(key, params.value) && {} };
      if (method === "perm.request") return { result: { granted: true } };
      if (method === "ui.notify") return { result: {} };
      const result = await look.call(method, params);
      if (result !== undefined) return { result };
      return method.startsWith("proc.") && method !== "proc.spawn"
        ? { result: {} }
        : { error: "unsupported" };
    } catch (error) {
      return { error: (error as { code?: string }).code ?? "io_error" };
    }
  });
  const lk = {
    id: look.id,
    state: view.state?.(),
    commands: look.commands ?? [],
    methods: [...`${HOST} ${ASKED}`.split(" "), ...(look.methods ?? [])],
    words: JSON.parse(read(`apps/${look.folder}/messages/en.json`)),
    theme: themeOf(scheme),
  };
  await page.addInitScript((lk) => Object.assign(window, { __lk: lk }), lk);
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
  await look.init?.(page);
  await page.route("**/_desk/app-sdk.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: sdk(`/@fs${repo}/packages`) }),
  );
  const served: Array<[string, string]> = [
    [`/lk07/${look.folder}/`, `apps/${look.folder}/ui/`],
    ["/endue.owners/lib/", "apps/owners/lib/"],
  ];
  for (const [at, folder] of served)
    await page.route(`**${at}**`, (route) => {
      const { pathname } = new URL(route.request().url());
      return route.fulfill({ path: join(repo, folder, pathname.slice(at.length)) });
    });
  await page.goto(`/lk07/${look.folder}/index.html`);
  await view.go?.(page);
  await expect(page.locator(view.shows).first()).toBeVisible({ timeout: 15_000 });
}

// git and Git Studio read a made-up repository with history, branches, a stash and changes; API
// Studio a seeded collection.
let work = "";
test.beforeAll(async () => {
  work = fs.mkdtempSync(join(tmpdir(), "lk07-"));
  const demo = join(repo, "apps/git-studio/dev/demo-repo.mjs");
  execFileSync("node", [demo, work], { stdio: "ignore" });
  await seedShop(join(work, "api"));
});
test.afterAll(() => fs.rmSync(work, { recursive: true, force: true }));

const git = gitIn(() => work);
let looked = 0;

const STUDIO_PAGES = "dashboard containers images volumes networks compose builds settings";

const LOOKS: Look[] = [
  {
    id: "desk.inspector",
    folder: "inspector",
    methods: ["cmd.recent", "perm.list", "app.list", "app.stats"],
    commands: ["desk.inspect.open"],
    call: (method, params) =>
      method === "cmd:desk.inspect.open"
        ? inspected[method.slice(4)][`${params.section}`]
        : inspected[method],
    views: {
      apps: { state: () => ({ section: "apps" }), shows: "#groups table" },
      tree: { state: () => ({ section: "tree" }), shows: "#groups table" },
    },
  },
  {
    id: "endue.git",
    folder: "git",
    call: git,
    views: {
      status: {
        state: () => ({ root: `${work}/lumen`, view: "status" }),
        shows: "#view [role=treeitem]",
      },
      log: {
        state: () => ({ root: `${work}/lumen`, view: "log" }),
        shows: "#view svg, #view [role=treeitem]",
      },
    },
  },
  {
    id: "endue.git-studio",
    folder: "git-studio",
    call: git,
    views: {
      history: {
        state: () => ({ repo: `${work}/lumen` }),
        shows: "#graph-host [role=row], #graph-host li",
      },
      welcome: { state: () => ({ recent: [`${work}/lumen`] }), shows: "#welcome *" },
    },
  },
  {
    id: "endue.docker",
    folder: "docker",
    call: engine(),
    views: { containers: { shows: "#view [role=treeitem]" } },
  },
  {
    id: "endue.docker-studio",
    folder: "docker-studio",
    call: engine(),
    views: Object.fromEntries(
      STUDIO_PAGES.split(" ").map((page) => [page, { state: () => ({ page }), shows: ".page" }]),
    ),
  },
  {
    id: "endue.api-studio",
    folder: "api-studio",
    methods: FS,
    call: disk(() => join(work, "api")),
    store: () => ({ collections: ["~/shop-api"], "active-envs": { "~/shop-api": "Local" } }),
    views: {
      collections: { shows: "text=Shop API" },
      request: {
        go: (page) => page.getByText("Health", { exact: true }).first().click(),
        shows: "text=Send",
      },
    },
  },
  {
    id: "endue.data",
    folder: "data",
    methods: FS,
    call: (method, params) =>
      method === "fs.read"
        ? bytes(JSON_FILE, params)
        : method === "fs.watch"
          ? { watchId: "w1" }
          : undefined,
    views: {
      empty: { shows: "#empty" },
      file: { go: (page) => visit(page, "~/data/app.json"), shows: "#tree [role=treeitem]" },
    },
  },
  {
    id: "endue.ports",
    folder: "ports",
    init: mac,
    commands: Object.keys(FEEDS).map((id) => id.slice(4)),
    call: (method, params) => {
      if (method.startsWith("cmd:")) return FEEDS[method];
      if (method !== "proc.spawn") return undefined;
      const { command, args = [] } = params as { command: string; args?: string[] };
      const tool = command.split("/").pop() ?? "";
      const said: Record<string, string | undefined> = {
        ps: owners.processes,
        "xcode-select": owners.tools,
        git: owners.git[`${args[1]}`],
        lsof: args.includes("cwd") ? owners.folders : owners.listeners,
      };
      const out = said[tool] ?? "";
      return { out, code: out ? 0 : 1 };
    },
    views: {
      radar: { shows: "canvas" },
      list: {
        go: (page) => page.getByRole("button", { name: "List" }).click(),
        shows: "#rows [role=row]",
      },
    },
  },
  {
    id: "endue.traffic",
    folder: "traffic",
    methods: FS,
    init: mac,
    store: () => ({ places }),
    commands: ["desk.agents.runs", "endue.terminal.sessions"],
    call: (method, params) => {
      if (method === "cmd:desk.agents.runs") return { runs: traffic.runs };
      if (method === "cmd:endue.terminal.sessions") return traffic.terminals;
      if (method === "fs.read" && params.path === placesPath) return bytes(placesFile, params);
      if (method.startsWith("fs."))
        throw failure(method === "fs.write" || method === "fs.mkdir" ? "" : "not_found");
      if (method !== "proc.spawn") return undefined;
      if (`${params.command}`.endsWith("/ps")) return { out: traffic.processes, code: 0 };
      looked += 1;
      return { out: traffic.looks[Math.min(looked, traffic.looks.length - 1)], code: 0 };
    },
    views: { map: { shows: "canvas" } },
  },
  {
    id: "endue.android-emulator",
    folder: "android-emulator",
    call: (method, params) => {
      if (method !== "proc.spawn") return undefined;
      const line = ((params.args ?? []) as string[]).join(" ");
      if (line.endsWith("screencap -p")) return { out: PNG, code: 0, encoding: "base64" };
      return { out: ADB.find(([re]) => re.test(line))?.[1] ?? "OK\r\n", code: 0 };
    },
    views: {
      devices: { shows: "#device" },
      connected: {
        go: async (page) => {
          await page.getByRole("button", { name: "Refresh devices" }).click();
          await page.getByRole("button", { name: "Connect", exact: true }).click();
        },
        shows: "#display",
      },
    },
  },
];

for (const look of LOOKS)
  for (const scheme of SCHEMES)
    test(`${look.folder} opens with its header and holds at 360px in ${scheme}`, async ({
      context,
    }, info) => {
      for (const [name, view] of Object.entries(look.views)) {
        const page = await context.newPage();
        await open(page, look, view, scheme);
        await page.screenshot({ path: info.outputPath(`${look.folder}-${name}-${scheme}.png`) });
        await reads(page);
        await page.setViewportSize({ width: 360, height: WIDE.height });
        await holds(page, 360);
        await page.close();
      }
    });

/** The terminal and Database on their fixture pages: the app's frame, at the size of a window. */
const run = (page: Page, id: string, args?: unknown) =>
  page.evaluate(([id, args]) => window.__desk.runtime.commands.run(id as string, args), [
    id,
    args,
  ] as const);
type Show = (page: Page, frame: FrameLocator) => Promise<unknown>;
const FRAMED: Array<{ app: string; folder: string; titled: boolean; views: Record<string, Show> }> =
  [
    {
      // The terminal is its dense view from edge to edge: the window's title names it.
      app: "test.terminal",
      folder: "terminal",
      titled: false,
      views: {
        shell: async (page, frame) => {
          await page.evaluate(() => window.__terminal.print(window.__terminal.pattern));
          await expect(frame.locator(".xterm-rows")).toContainText("test pattern");
        },
      },
    },
    {
      app: "endue.database",
      folder: "database",
      titled: true,
      views: {
        tree: (_, frame) =>
          expect(frame.locator("#tree [role=treeitem]").first()).toContainText("fixture"),
        console: async (page, frame) => {
          await run(page, "endue.database.console", { connection: "fixture" });
          const editor = frame.getByRole("textbox", { name: "SQL" });
          await editor.click();
          await editor.fill("select * from people;");
          await editor.press("ControlOrMeta+Enter");
          await expect(frame.locator("#result [role=gridcell]").first()).toHaveText("1");
        },
      },
    },
  ];

/** Size the app's frame to `width` x WIDE.height, out of the desk's grid. */
const size = (page: Page, app: string, width: number) =>
  page.locator(`[data-surface="${app}"]`).evaluate(
    (el, [width, height]) => {
      const rules = `position:fixed;left:0;top:0;width:${width + 40}px;height:${height + 80}px;max-width:none;max-height:none;`;
      (el as HTMLElement).style.cssText += `;${rules.replaceAll(";", "!important;")}`;
      const frame = el.querySelector("iframe") as HTMLElement;
      frame.style.cssText += `;width:${width}px!important;height:${height}px!important`;
    },
    [width, WIDE.height] as const,
  );

for (const { app, folder, titled, views } of FRAMED)
  for (const scheme of SCHEMES)
    test(`${folder} opens with its header and holds at 360px in ${scheme}`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      for (const [name, show] of Object.entries(views)) {
        await page.goto(`/${folder}.html`);
        await page.waitForFunction(() => window.__desk !== undefined);
        await page.evaluate(() => window.__desk.clock.advance(1000));
        await run(page, `desk.theme.${scheme}`);
        await run(page, "desk.apps.open", { app });
        const iframe = page.locator(`[data-surface="${app}"] iframe`);
        await expect(iframe).toBeVisible();
        await size(page, app, WIDE.width);
        const frame = iframe.contentFrame();
        await expect(frame.locator("html")).toHaveAttribute("data-scheme", scheme);
        await show(page, frame);
        await iframe.screenshot({ path: info.outputPath(`${folder}-${name}-${scheme}.png`) });
        await reads(frame, titled);
        await size(page, app, 360);
        await holds(frame, 360);
      }
    });

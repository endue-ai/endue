import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Frame, type Page, type TestInfo, test } from "@playwright/test";
import { DEFAULT_THEME_SETTINGS, resolveTheme } from "../src/theme";
import { open as firstRun, run, until, untilScene } from "./first-run";

// The apps next to the shell read like one product (LK-05, #1469): each page of the 11 apps beside it,
// in light and dark at 962x680, held to docs/design-system.md's screen check: a centre window opens
// with `.desk-header`, no text in capitals or under 11px, no chosen row in the ink fill, the page holds
// at 360px wide. Each page's picture (its frame only) is kept as <app>-<page>-<scheme>.png.
const repo = join(import.meta.dirname, "../../..");
const SCHEMES = ["light", "dark"] as const;
type Scheme = (typeof SCHEMES)[number];
const WINDOW = { width: 962, height: 680 };

test.use({ viewport: WINDOW, deviceScaleFactor: 1, locale: "en-US", timezoneId: "UTC" });

const iframe = (page: Page, id: string) => page.locator(`[data-surface="${id}"] iframe`).first();
async function frameOf(page: Page, id: string): Promise<Frame> {
  await expect(iframe(page, id)).toBeVisible();
  const frame = await (await iframe(page, id).elementHandle())?.contentFrame();
  if (!frame) throw new Error(`no ${id} frame`);
  return frame;
}

/** What breaks the screen check in the frame: capitals, text under 11px, a chosen row in ink. */
const audit = (frame: Frame) =>
  frame.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("span"));
    probe.style.background = "var(--desk-primary)";
    const ink = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const found: string[] = [];
    for (const el of document.body.querySelectorAll("*")) {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (box.width === 0 || box.height === 0 || style.visibility === "hidden") continue;
      const name = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}`;
      const words = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());
      if (words && Number.parseFloat(style.fontSize) < 11) found.push(`under 11px: ${name}`);
      if (words && style.textTransform === "uppercase") found.push(`capitals: ${name}`);
      if (el.matches('[aria-selected="true"], [aria-current]') && style.backgroundColor === ink)
        found.push(`filled selection: ${name}`);
    }
    return found;
  });

/** How far the page sticks out sideways when its window is `width` wide. */
async function overflowAt(page: Page, id: string, frame: Frame, width = 360) {
  const el = iframe(page, id);
  const style = (await el.getAttribute("style")) ?? "";
  const narrow = { width: `${width}px`, minWidth: "0", maxWidth: "none" };
  await el.evaluate((node, size) => Object.assign(node.style, size), narrow);
  await expect.poll(() => frame.evaluate(() => innerWidth)).toBe(width);
  const over = await frame.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await el.evaluate((node, s) => node.setAttribute("style", s), style);
  return over;
}

/** `window`: a centre window, opened with `.desk-header`, its frame sized to the window; `wide`: no
 * 360px check (the first run runs in the app's whole window, 1024 wide at least). */
type Look = { window?: boolean; wide?: boolean };

/** Hold page `name` of `app` to the screen check, and keep its pictures in both schemes. */
async function look(page: Page, info: TestInfo, id: string, name: string, options: Look = {}) {
  const frame = await frameOf(page, id);
  // A centre window at 962x680: its surface over the desk at the top left, the frame filling it.
  const fixed = { position: "fixed", inset: "0 auto auto 0", zIndex: "99", maxHeight: "none" };
  const box = { ...fixed, width: "962px", height: "680px", maxWidth: "none" };
  if (options.window)
    await page
      .locator(`[data-surface="${id}"]`)
      .first()
      .evaluate((node: HTMLElement, size) => {
        Object.assign(node.style, size);
        Object.assign(node.querySelector("iframe")?.style ?? {}, { width: "100%", height: "100%" });
      }, box);
  for (const scheme of SCHEMES) {
    await page.evaluate((s) => {
      const runtime = window.__shell?.desk.runtime ?? window.__desk?.runtime;
      return runtime?.settings.set("desk.theme.scheme", s);
    }, scheme);
    await expect
      .poll(() => frame.evaluate(() => document.documentElement.dataset.scheme))
      .toBe(scheme);
    await keep(page, info, id, frame, `${name}-${scheme}`, options);
  }
  if (!options.wide)
    expect.soft(await overflowAt(page, id, frame), `${name} at 360px`).toBeLessThanOrEqual(0);
}

type Keep = [page: Page, info: TestInfo, id: string, frame: Frame, file: string, options: Look];
async function keep(...[page, info, id, frame, file, options]: Keep) {
  if (options.window) {
    const header = frame.locator("body .desk-header").first();
    await expect.soft(header.locator(".desk-header-title"), file).not.toBeEmpty({ timeout: 1000 });
    const filled = await header.locator(".desk-btn-primary:visible").count();
    expect.soft(filled, file).toBeLessThanOrEqual(1);
  }
  const shot = { path: info.outputPath(`${file}.png`), animations: "disabled" } as const;
  await iframe(page, id).screenshot(shot);
  expect.soft(await audit(frame), file).toEqual([]);
}

// The launcher and the shortcuts have no fixture page: each is its own page on the SDK's test host
// with the desk's answers it asks for.
const manifests = readdirSync(join(repo, "apps"))
  .filter((dir) => existsSync(join(repo, "apps", dir, "app.json")))
  .map((dir) => JSON.parse(readFileSync(join(repo, "apps", dir, "app.json"), "utf8")))
  .filter((m) => m.kind === "ui" && m.icon);

function sdk(app: string, scheme: Scheme, setup: string) {
  const json = (path: string) => JSON.parse(readFileSync(join(repo, "apps", app, path), "utf8"));
  const manifest = json("app.json");
  const { themes } = json("../theme/app.json").contributes;
  const system = { dark: scheme === "dark", highContrast: false, reducedMotion: true };
  const theme = resolveTheme(themes, { ...DEFAULT_THEME_SETTINGS, scheme }, system);
  const at = (path: string) => `/@fs${join(repo, path).split("\\").join("/")}`;
  return `import * as real from "${at("packages/app-sdk/src/index.ts")}";
  import { createTestHost } from "${at("packages/app-sdk/src/testing/index.ts")}";
  export * from "${at("packages/app-sdk/src/index.ts")}";
  const theme = ${JSON.stringify({ ...theme, reducedMotion: true })};
  const options = { appId: ${JSON.stringify(manifest.id)}, grants: ${JSON.stringify(manifest.permissions)},
    manifestCommands: ${JSON.stringify(manifest.contributes?.commands ?? [])},
    messages: { folder: "messages", catalogs: { en: ${JSON.stringify(json("messages/en.json"))} } } };
  ${setup}
  const host = (window.__host = createTestHost(options));
  const root = document.documentElement;
  for (const [name, value] of Object.entries(theme.variables)) root.style.setProperty(name, value);
  Object.assign(root.dataset, { scheme: theme.scheme, contrast: theme.contrast, motion: "reduce" });
  export const defineUiApp = (app) => { const ctx = real.defineUiApp(app, host.transport); host.theme(theme); return ctx; };`;
}

/** App `app`'s own page alone in the window, in `scheme`, its desk set up by `setup`. */
async function alone(page: Page, app: string, scheme: Scheme, setup = "") {
  await page.unrouteAll();
  const body = sdk(app, scheme, setup);
  await page.route("**/_desk/app-sdk.js", (r) =>
    r.fulfill({ contentType: "text/javascript", body }),
  );
  await page.route(`**/${app}-look/**`, (route) => {
    const file = new URL(route.request().url()).pathname.split(`/${app}-look/`)[1] ?? "";
    return route.fulfill({ path: join(repo, "apps", app, file) });
  });
  await page.setViewportSize(WINDOW);
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
  await page.goto(`/${app}-look/ui/index.html`);
  await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
}

/** Keep the standalone page's picture, held to the screen check, and its fit at 360px. */
async function aloneLook(page: Page, info: TestInfo, file: string) {
  await page.screenshot({ path: info.outputPath(`${file}.png`), animations: "disabled" });
  expect.soft(await audit(page.mainFrame()), file).toEqual([]);
  if (!file.endsWith("-light")) return;
  await page.setViewportSize({ ...WINDOW, width: 360 });
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(360);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect.soft(over, `${file} at 360px`).toBeLessThanOrEqual(0);
}

type Host = { __host: { invoke(id: string): unknown } };
const apps = (count: number) =>
  `options.handlers = { ...options.handlers,
    "app.list": () => ({ apps: ${JSON.stringify(
      manifests.slice(0, count).map((manifest, i) => {
        const state =
          i === 3 ? { status: "failed", error: "entry is missing" } : { status: "ready" };
        return { id: manifest.id, ...state, enabled: true, builtIn: true, revision: 1, manifest };
      }),
    )} }),
    "store.get": () => ({ value: ${JSON.stringify(manifests.slice(4, 8).map((m) => m.id))} }),
    "store.set": () => ({}), "ui.notify": () => ({ notificationId: "n" }) };`;

test("launcher: the grid, a search that finds nothing, and a list that failed", async ({
  page,
}, info) => {
  const failing = `options.refuse = { "app.list": "io_error" };`;
  const cases = { grid: [apps(24), ""], none: [apps(24), "zzz"], failed: [failing, ""] };
  for (const [name, [setup, typed]] of Object.entries(cases))
    for (const scheme of SCHEMES) {
      await alone(page, "launcher", scheme, setup);
      await page.evaluate(() => (window as never as Host).__host.invoke("endue.launcher.open"));
      await expect(page.locator(name === "failed" ? "#failed" : "#all")).toBeVisible();
      if (typed) await page.locator("#find").fill(typed);
      await aloneLook(page, info, `launcher-${name}-${scheme}`);
    }
});

test("shortcuts: the list with a chosen one, none yet, and another system", async ({
  page,
}, info) => {
  const mac = `Object.defineProperty(Navigator.prototype, "platform", { get: () => "MacIntel" });`;
  const list = (shortcuts: object[]) =>
    `${mac} options.commands = { "desk.shortcuts.list": () => ({ shortcuts: ${JSON.stringify(shortcuts)} }) };
    options.settings = { chosen: [{ id: "A1B2C3D4", name: "Movie time", tier: "ask", phrases: ["movie time"] }] };`;
  const names = { A1B2C3D4: "Movie time", E5F6A7B8: "Lights off", C9D0E1F2: "Morning briefing" };
  const shortcuts = Object.entries(names).map(([id, name]) => ({ id, name }));
  for (const [name, setup] of Object.entries({ list: list(shortcuts), empty: list([]), other: "" }))
    for (const scheme of SCHEMES) {
      await alone(page, "shortcuts", scheme, setup);
      await expect(page.locator(".desk-header-title")).toHaveText("Shortcuts");
      await expect(page.locator("#loading")).toBeHidden();
      await aloneLook(page, info, `shortcuts-${name}-${scheme}`);
    }
});

test("palette: the commands and their groups", async ({ page }, info) => {
  await page.goto("/desk.html?lang=en");
  await page.waitForFunction(() => window.__desk !== undefined);
  await page.evaluate(() => window.__desk.runtime.apps?.ready);
  const ready = () => page.evaluate(() => window.__desk.runtime.commands.has("desk.palette.open"));
  await expect.poll(ready).toBe(true);
  expect(await runs(page, "desk.palette.open")).toBe("ok");
  const frame = await frameOf(page, "desk.palette");
  await expect(frame.getByRole("option").first()).toBeVisible();
  await look(page, info, "desk.palette", "palette-commands");
  await frame.getByTestId("query").fill("theme");
  await expect(frame.getByRole("option").first()).toBeVisible();
  await look(page, info, "desk.palette", "palette-search");
});

test("sidebar and toolbar: the apps, one failed, and the drawers", async ({ page }, info) => {
  await page.goto("/edges.html?lang=en&broken=test.counter");
  await page.waitForFunction(() => window.__desk !== undefined);
  await page.evaluate(() => window.__desk.runtime.apps?.ready);
  const sidebar = await frameOf(page, "endue.sidebar");
  await expect(sidebar.locator("li")).not.toHaveCount(0);
  await look(page, info, "endue.sidebar", "sidebar-apps");
  const bar = await frameOf(page, "endue.toolbar");
  await look(page, info, "endue.toolbar", "toolbar-closed");
  await bar.getByRole("button", { name: /^Apps/ }).click();
  await look(page, info, "endue.toolbar", "toolbar-apps");
  await bar.getByRole("button", { name: /^Access/ }).click();
  await look(page, info, "endue.toolbar", "toolbar-access");
});

test("first run: the microphone, the card, sign-in, the sources and the first task", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  for (const [name, query, ready] of [
    ["microphone", "?resume=microphone", "Use my microphone"],
    // What she would switch on, a question of its own, in the kit's lists and switches (ADR 0997).
    ["setup", "?resume=setup&listening=1&setup=found&devtools=3", "Start as suggested"],
    ["sign-in", "?resume=sign-in", "Skip for now"],
    ["sources", "?resume=desk", "Later"],
    ["task", "?resume=task&connect=calendar", "Plan my week"],
  ] as const) {
    const frame = await firstRun(page, `${query}&lang=en`);
    if (name === "sign-in") await untilScene(page, frame, "sign-in");
    await until(page, frame.getByRole("button", { name: ready }));
    await run(page, 1000);
    await look(page, info, "endue.onboarding", `onboarding-${name}`, { wide: true });
  }
});

/** The views page (views.html) with `query`, once the view engines answer. */
async function views(page: Page, query: string) {
  await page.clock.setFixedTime("2026-10-30T09:00:00+09:00");
  await page.goto(`/views.html?lang=en${query}`);
  // The fixture server may load the page again once it has bundled what the page imports.
  await page.waitForTimeout(3000);
  await page.waitForFunction(() => window.__views !== undefined);
  await page.evaluate(() => window.__views.ready);
  await page.evaluate(() => window.__desk.runtime.apps?.ready);
  const has = (c: string) => page.evaluate((id) => window.__desk.runtime.commands.has(id), c);
  await expect
    .poll(async () => (await has("desk.views.open")) && has("desk.universal.build"))
    .toBe(true);
}
/** Run command `id`: "ok", or why it failed; `wait` false runs it without waiting for its end. */
function runs(page: Page, id: string, args?: object, wait = true) {
  return page.evaluate(
    async ([id, args, wait]) => {
      const done = Promise.resolve(window.__desk.runtime.commands.run(id, args));
      return wait ? done.then(() => "ok", String) : "ok";
    },
    [id, args, wait] as const,
  );
}

test("views: a view and a table", async ({ page }, info) => {
  test.setTimeout(90_000);
  await views(page, "");
  expect(await runs(page, "desk.views.open", { id: "test.view-today" })).toBe("ok");
  const frame = await frameOf(page, "desk.views");
  await expect(frame.locator('[data-component="list"][data-state="ready"]')).toBeVisible();
  await look(page, info, "desk.views", "views-today");
  // The table's tasks come from example.jira, on a page of their own.
  await views(page, "&jira=1");
  await runs(page, "desk.views.open", { id: "example.open-tasks" });
  const table = await frameOf(page, "desk.views");
  await expect(table.locator('[data-component="table"][data-state="ready"]')).toBeVisible();
  await look(page, info, "desk.views", "views-table");
});

test("universal views: the builder and a built board", async ({ page }, info) => {
  test.setTimeout(90_000);
  await views(page, "&propose=1");
  await runs(page, "desk.universal.build", undefined, false);
  const frame = await frameOf(page, "desk.universal");
  const builder = frame.locator(".builder");
  await builder.locator('input[aria-label="Where"]').fill("~/boards/launch.yaml");
  await builder.getByRole("button", { name: "Load" }).click();
  await builder.locator('[data-shape="kanban"]').click();
  await expect(builder.locator("desk-universal-view .column-title .name")).toHaveCount(3);
  await look(page, info, "desk.universal", "universal-builder");
  await builder.getByRole("button", { name: "Save view" }).click();
  await expect(frame.locator("#root > desk-universal-view .column-title .name")).toHaveCount(3);
  await look(page, info, "desk.universal", "universal-board");
});

test("Eris: now, her conversations, one opened, and her HUD", async ({ page }, info) => {
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.goto("/onboarding.html?apps=eris&brain=echo&lang=en");
  await page.waitForFunction(() => window.__desk !== undefined);
  const frame = await frameOf(page, "endue.eris");
  await expect(frame.locator("#say")).toHaveJSProperty("inert", false);
  for (const line of ["plan the trip to Busan", "and book the KTX train"]) {
    await frame.getByLabel("Talk to Eris").fill(line);
    await frame.getByLabel("Talk to Eris").press("Enter");
    await page.clock.runFor(0);
    await page.waitForTimeout(200);
    await page.clock.runFor(1600);
  }
  await look(page, info, "endue.eris", "eris-now");
  await frame.getByRole("tab", { name: "Conversations" }).click();
  await expect(frame.locator("#list [data-conversation]")).not.toHaveCount(0);
  await look(page, info, "endue.eris", "eris-conversations");
  await frame.locator("#list [data-conversation]").first().click();
  await expect(frame.locator("#opened")).toBeVisible();
  await look(page, info, "endue.eris", "eris-opened");

  // Her island come down is 540 wide (ADR 0846): the page a little wider, so all of it shows.
  await page.setViewportSize({ width: 560, height: 200 });
  await page.goto("/apps/endue.eris/ui/hud.html?lang=en");
  await page.waitForFunction(() => "deskHud" in window);
  for (const scheme of SCHEMES) {
    await page.evaluate((s) => {
      document.documentElement.dataset.scheme = s;
      const hud = (window as never as { deskHud: { show(view: object): void } }).deskHud;
      const line = "Two meetings, the first at 10.";
      const view = { ring: "speaking", heard: "what's on tomorrow", line, follow: 0, lang: "en" };
      hud.show({ ...view, choices: [] });
    }, scheme);
    await expect(page.locator("#hud")).toBeVisible();
    await page.locator("#hud").screenshot({ path: info.outputPath(`eris-hud-${scheme}.png`) });
  }
});

test("agents: Home, its activity, a Studio and New agent", async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.clock.setFixedTime("2026-11-07T09:00:00Z");
  await page.goto("/agents.html");
  await page.waitForFunction(() => window.__desk !== undefined);
  await page.evaluate(() => window.__desk.runtime.apps?.ready);
  expect(await runs(page, "desk.apps.open", { app: "endue.agents" })).toBe("ok");
  const frame = await frameOf(page, "endue.agents");
  await expect(frame.locator("#grid > li")).toHaveCount(5);
  await look(page, info, "endue.agents", "agents-home", { window: true });
  await frame.getByRole("tab", { name: "Activity" }).click();
  await look(page, info, "endue.agents", "agents-activity", { window: true });
  await frame.getByRole("tab", { name: "Agents" }).click();
  await frame.locator("#grid > li").first().click();
  await expect(frame.locator("#page-studio")).toBeVisible();
  await look(page, info, "endue.agents", "agents-studio", { window: true });
  await frame.locator("#new-agent").click();
  await expect(frame.locator("#page-create")).toBeVisible();
  await look(page, info, "endue.agents", "agents-create", { window: true });
});

test("local agents: each of its five views", async ({ page }, info) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 980 });
  await page.clock.setFixedTime(new Date("2026-01-06T12:00:00Z"));
  const id = "endue.local-agents";
  /** The window `width` wide at `tab`: a frame a resize loads again starts at its first view. */
  const at = async (tab: string, width: number) => {
    const size = { width: `${width}px`, height: "680px" };
    await iframe(page, id).evaluate((node, s) => Object.assign(node.style, s), size);
    await page.waitForTimeout(300);
    const frame = await frameOf(page, id);
    await frame.getByRole("tab", { name: tab, exact: true }).click();
    return frame;
  };
  for (const scheme of SCHEMES) {
    await page.goto(`/agent-session.html?entry=app&scheme=${scheme}`);
    for (const tab of ["Agents", "Chat", "Compare", "Board", "Activity"]) {
      const file = `local-agents-${tab.toLowerCase()}`;
      await keep(page, info, id, await at(tab, 962), `${file}-${scheme}`, { window: true });
      if (scheme !== "light") continue;
      const frame = await at(tab, 360);
      const over = await frame.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect.soft(over, `${file} at 360px`).toBeLessThanOrEqual(0);
    }
  }
});

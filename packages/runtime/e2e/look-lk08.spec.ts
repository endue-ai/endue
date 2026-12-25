import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { expect, type Frame, type Page, test } from "@playwright/test";
import { sample as chatSample } from "../../../apps/chat/tests/chat-fixtures";
import { port } from "./port";

// The communication and schedule apps read like one product (LK-08, #1472): every page of mail,
// chat, calendar, routines, projects, social-studio, browser and web, in the sandboxed frame an app
// page gets, in the light and the dark scheme at 962×680, and held at 360 px wide. A window page
// opens with the page header (`.desk-header`: its title, then its actions, one filled at most); the
// Browser's toolbar is its header. Each picture is the window's page alone, written to the run's
// output folder as <app>-<page>-<scheme>.png.
//
// The apps without a fixture page of their own (chat, calendar, browser) open on mail.html's: one
// app over the desk.* policies on the browser stub. This file swaps the app the page installs, serves
// the app's folder as the fixture server serves the others, and gives the stub what the page reads
// (messages in the index, files to open, a web view).
const REPO = join(import.meta.dirname, "../../..");
const WIDE = { width: 962, height: 680 };
const NARROW = 360;
/** The apps the fixture server serves itself (e2e/vite.config.ts). */
const SERVED = ["mail", "routines", "projects", "social-studio", "web"];
const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
};
const CSP = readFileSync(join(REPO, "crates/desk-web/src/app-csp.txt"), "utf8")
  .trim()
  .replaceAll(
    "{sources}",
    `http://127.0.0.1:${port} http://localhost:${port} http://*.localhost:${port}`,
  );

type Setup = {
  /** Files on the stub's disk, as text, by path. */
  files?: Record<string, string>;
  /** Items the index holds besides the stub's own. */
  items?: unknown[];
  /** No connector brings anything: nothing is connected. */
  bare?: boolean;
  /** A web view that opens and shows its address (web.*). */
  web?: boolean;
};
type Fixture = { page: string; dir: string; ready: string; setup?: Setup; header?: false };
type Step = (frame: Frame, page: Page) => Promise<unknown>;

test.use({
  timezoneId: "UTC",
  locale: "en-US",
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
});
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-10-30T03:00:00Z"));
});

/** The stub's answers a Setup asks for, made in the page (handlers are functions there). */
function stubSetup(setup: Setup) {
  const bytes = (text: string) => new TextEncoder().encode(text);
  const files = Object.fromEntries(
    Object.entries(setup.files ?? {}).map(([p, t]) => [p, bytes(t)]),
  );
  const handlers: Record<string, (params: Record<string, unknown>) => unknown> = {};
  if (setup.files) {
    handlers["fs.url"] = () => {
      throw new Error("no URL in this fixture");
    };
    handlers["fs.read"] = ({ path, offset = 0, length, encoding = "base64" }) => {
      const file = files[path as string];
      if (!file) throw new Error(`No fixture ${path}`);
      const end = length === undefined ? undefined : (offset as number) + (length as number);
      const part = file.subarray(offset as number, end);
      if (encoding === "utf8")
        return { content: new TextDecoder().decode(part), encoding, size: file.length };
      let text = "";
      for (const byte of part) text += String.fromCharCode(byte);
      return { content: btoa(text), encoding: "base64", size: file.length };
    };
    handlers["fs.watch"] = ({ path }) => ({ watchId: `watch:${path}` });
  }
  if (setup.bare) handlers["connector.list"] = () => ({ connectors: [] });
  if (setup.web) {
    const shown = { viewId: "v1", url: "https://endue.ai/design", title: "endue design" };
    handlers["web.open"] = () => {
      setTimeout(() => {
        const event = {
          event: "web.changed",
          data: { ...shown, loading: false, canGoBack: true, canGoForward: false },
        };
        (
          window as unknown as { __lk08core?: { stub: { emit(e: unknown): void } } }
        ).__lk08core?.stub.emit(event);
      }, 50);
      return { viewId: shown.viewId };
    };
    for (const method of ["web.place", "web.focus", "web.load", "web.go", "web.close"])
      handlers[method] = () => ({});
  }
  (window as unknown as { __lk08: unknown }).__lk08 = { handlers, items: setup.items ?? [] };
}

/** The mail fixture's module with app `dir` in mail's place, the stub's answers and grants added. */
function swapped(source: string, dir: string) {
  return `${source
    .replace(/(import mailManifest from "[^"]*\/apps\/)mail(\/app\.json\?import")/, `$1${dir}$2`)
    .replace(/browserCore\(\{/, "browserCore({ handlers: window.__lk08?.handlers,")}
window.__lk08core = core;
for (const item of window.__lk08?.items ?? []) core.upsert(item);
core.client.onEvent((event) => {
  if (event.event === "perm.prompt")
    void core.client.call("perm.answer", { promptId: event.data.promptId, granted: true, scope: { permission: "perm:manage" } });
});
window.__lk08ready = (async () => {
  for (const permission of mailManifest.permissions ?? [])
    await core.client.forward({ id: 1, method: "perm.request", params: { permission, reason: "The look fixture" } }, mailManifest.id).catch(() => {});
})();`;
}

/** Open fixture `f` and its app's window at 962×680, and resolve with the app's frame. */
async function open(page: Page, f: Fixture) {
  const id = `endue.${f.dir}`;
  const files = new RegExp(`^http://[^/]+/(apps/)?${id.replace(".", "\\.")}/`);
  if (!SERVED.includes(f.dir)) {
    // A document the test serves has no address of its own, so the frame may not reach the
    // fixture server: what it asks of the server comes through the test too.
    await page.context().route(`http://127.0.0.1:${port}/**`, async (route) => {
      if (route.request().frame().parentFrame() === null) return route.fallback();
      return route.fulfill({ response: await route.fetch() });
    });
    await page.context().route(files, (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^\/(apps\/)?[^/]+\//, "");
      const file = join(REPO, "apps", f.dir, path);
      if (!existsSync(file)) return route.fulfill({ status: 404 });
      return route.fulfill({
        path: file,
        headers: {
          "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "no-store",
          ...(file.endsWith(".html") ? { "Content-Security-Policy": CSP } : {}),
        },
      });
    });
  } else
    await page.context().route(`**/${id}/messages/*.json`, (route) =>
      route.fulfill({
        path: join(
          REPO,
          "apps",
          f.dir,
          new URL(route.request().url()).pathname.slice(id.length + 2),
        ),
      }),
    );
  const swap = f.page === "mail.html" && f.dir !== "mail";
  if (swap)
    // The page's own mail.ts, not another module of that name (messenger/mail.ts).
    await page.route(/^http:\/\/[^/]+\/mail\.ts(\?.*)?$/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: swapped(await response.text(), f.dir) });
    });
  await page.addInitScript(stubSetup, f.setup ?? {});
  await page.goto(`/${f.page}${swap ? "?modules=1" : ""}`);
  await page.waitForFunction(() => window.__desk !== undefined);
  await page.evaluate(() => window.__desk.runtime.apps?.ready);
  await page.evaluate(() => (window as unknown as { __lk08ready?: Promise<void> }).__lk08ready);
  await page.evaluate((app) => window.__desk.runtime.commands.run("desk.apps.open", { app }), id);
  const surface = `[data-surface="${id}"]`;
  const iframe = page.locator(`${surface} iframe`);
  await expect(iframe).toBeVisible();
  await page.addStyleTag({
    content: `.desk-surfaces { display: block !important; }
      ${surface} { width: ${WIDE.width + 2}px !important; height: ${WIDE.height + 42}px !important; }`,
  });
  await size(page, id, WIDE.width);
  const frame = await (await iframe.elementHandle())?.contentFrame();
  if (!frame) throw new Error(`no ${id} frame`);
  await expect(frame.locator(f.ready).first()).toBeVisible();
  return frame;
}

/** Give app `id`'s page `width` × 680. */
async function size(page: Page, id: string, width: number) {
  const iframe = page.locator(`[data-surface="${id}"] iframe`);
  await iframe.evaluate(
    (el, [w, h]) => {
      (el as HTMLElement).style.cssText += `;width:${w}px!important;height:${h}px!important`;
    },
    [width, WIDE.height],
  );
  const frame = await (await iframe.elementHandle())?.contentFrame();
  await expect.poll(() => frame?.evaluate(() => innerWidth)).toBe(width);
}

const scheme = (page: Page, frame: Frame, value: "light" | "dark") =>
  page
    .evaluate((v) => window.__desk.runtime.settings.set("desk.theme.scheme", v), value)
    .then(() => expect(frame.locator("html")).toHaveAttribute("data-scheme", value));

const FIXTURES: Record<string, Fixture> = {
  mail: { page: "mail.html", dir: "mail", ready: "#list [role=option]" },
  chat: { page: "mail.html", dir: "chat", ready: ".conv", setup: { items: chatSample() } },
  "chat-bare": { page: "mail.html", dir: "chat", ready: ".empty-state", setup: { bare: true } },
  calendar: {
    page: "mail.html",
    dir: "calendar",
    ready: "#grid",
    setup: { files: { "~/Calendar/work.ics": ics() } },
  },
  routines: { page: "routines.html", dir: "routines", ready: "#empty" },
  projects: { page: "projects.html", dir: "projects", ready: ".card" },
  "projects-empty": {
    page: "projects.html?empty=1",
    dir: "projects",
    ready: ".empty [data-connect]",
  },
  social: { page: "social-studio.html", dir: "social-studio", ready: "#list .row" },
  browser: { page: "mail.html", dir: "browser", ready: "#address", header: false },
  "browser-page": {
    page: "mail.html",
    dir: "browser",
    ready: "#address",
    header: false,
    setup: { web: true },
  },
  web: { page: "mail.html", dir: "web", ready: "#empty", setup: { files: webFiles() } },
};

const click =
  (selector: string): Step =>
  (frame) =>
    frame.locator(selector).filter({ visible: true }).first().click();
const run =
  (command: string, args: Record<string, unknown> = {}): Step =>
  (_frame, page) =>
    page.evaluate(([c, a]) => window.__desk.runtime.commands.run(c as string, a), [
      command,
      args,
    ] as const);
const openFile =
  (path: string, shows: string): Step =>
  async (frame, page) => {
    await run("desk.files.open", { path })(frame, page);
    await expect(frame.locator(shows).filter({ visible: true }).first()).toBeVisible();
  };
const general: Step = (frame) => frame.getByRole("option", { name: /^#general/ }).click();

/** Each page of each app: its fixture, and the steps that bring it on screen. */
const PAGES: Array<[app: string, name: string, fixture: string, steps: Step[]]> = [
  ["mail", "inbox", "mail", []],
  ["mail", "reader", "mail", [click("#list [role=option]")]],
  ["mail", "compose", "mail", [click("#compose")]],
  ["mail", "empty", "mail", [click('#mailboxes [data-mailbox="junk"]')]],
  ["chat", "pick", "chat", []],
  ["chat", "conversation", "chat", [general]],
  ["chat", "thread", "chat", [general, click(".replies")]],
  ["chat", "inbox", "chat", [click('#layouts [data-layout="inbox"]')]],
  ["chat", "timeline", "chat", [click('#layouts [data-layout="timeline"]')]],
  ["chat", "columns", "chat", [click('#layouts [data-layout="columns"]')]],
  ["chat", "connect", "chat-bare", []],
  ["calendar", "month", "calendar", [openFile("~/Calendar/work.ics", ".event")]],
  [
    "calendar",
    "week",
    "calendar",
    [openFile("~/Calendar/work.ics", ".event"), click('[data-mode="week"]')],
  ],
  [
    "calendar",
    "day",
    "calendar",
    [openFile("~/Calendar/work.ics", ".event"), click('[data-mode="day"]')],
  ],
  [
    "calendar",
    "agenda",
    "calendar",
    [openFile("~/Calendar/work.ics", ".event"), click('[data-mode="agenda"]')],
  ],
  ["calendar", "editor", "calendar", [openFile("~/Calendar/work.ics", ".event"), click("#new")]],
  ["calendar", "empty", "calendar", []],
  ["routines", "empty", "routines", []],
  ["routines", "list", "routines", [addRoutine]],
  ["routines", "edit", "routines", [click("#new")]],
  ...["kanban", "swimlane", "list", "table", "timeline", "calendar"].map(
    (view) =>
      ["projects", view, "projects", [click(`#views [data-view="${view}"]`)]] as [
        string,
        string,
        string,
        Step[],
      ],
  ),
  ["projects", "detail", "projects", [click(".card")]],
  ["projects", "empty", "projects-empty", []],
  ["social-studio", "feed", "social", []],
  ["social-studio", "detail", "social", [click("#list .row")]],
  ...["replies", "numbers", "drafts"].map(
    (view, i) =>
      [
        "social-studio",
        view,
        "social",
        [
          (frame: Frame) =>
            frame
              .locator("#views [role=tab]")
              .nth(i + 1)
              .click(),
        ],
      ] as [string, string, string, Step[]],
  ),
  ["browser", "start", "browser", []],
  ["browser", "page", "browser-page", []],
  ["web", "empty", "web", []],
  ["web", "page", "web", [openFile("~/Saved/welcome.html", "#page")]],
  ["web", "source", "web", [openFile("~/Saved/welcome.html", "#page"), click("#source-toggle")]],
  ["web", "link", "web", [openFile("~/Saved/endue.url", "#card")]],
  ["web", "feed", "web", [openFile("~/Saved/news.rss", "#entries")]],
];

async function addRoutine(frame: Frame) {
  await frame.locator("#new").click();
  await frame.locator('[name="name"]').fill("Morning brief");
  await frame.locator('[name="line"]').fill("Tell me what is on today.");
  await frame.locator('[name="at"]').fill("09:00");
  await frame.getByRole("button", { name: "Save routine" }).click();
  const row = frame.locator("#routine-rows li");
  await row.getByRole("button", { name: "Run now" }).click();
  await expect(frame.locator("#run-rows li")).toHaveCount(1);
}

for (const [app, name, fixture, steps] of PAGES)
  test(`${app} ${name}: the page header, the roles, light and dark, and 360 px`, async ({
    page,
  }, info) => {
    const f = FIXTURES[fixture] as Fixture;
    const frame = await open(page, f);
    for (const step of steps) await step(frame, page);
    for (const value of ["light", "dark"] as const) {
      await scheme(page, frame, value);
      await page.waitForTimeout(150);
      await page
        .locator(`[data-surface="endue.${f.dir}"] iframe`)
        .screenshot({ path: info.outputPath(`${app}-${name}-${value}.png`) });
    }
    if (f.header !== false) {
      // The page opens with its header: a title, and one filled button at most.
      const header = frame.locator(".desk-header").first();
      await expect(header).toBeVisible();
      await expect(header.locator(".desk-header-title")).toBeVisible();
      expect(await header.locator(".desk-btn-primary:visible").count()).toBeLessThanOrEqual(1);
    }
    // The page holds at 360 px: nothing needs a sideways scroll of the page.
    await size(page, `endue.${f.dir}`, NARROW);
    await expect
      .poll(() => frame.evaluate(() => document.documentElement.scrollWidth - innerWidth))
      .toBeLessThanOrEqual(1);
  });

/** A work calendar of the fixture's week: meetings, an all-day day and a weekly standup. */
function ics() {
  const event = (uid: string, start: string, end: string, summary: string, more = "") =>
    `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTAMP:20261001T000000Z\r\nDTSTART${start}\r\nDTEND${end}\r\nSUMMARY:${summary}\r\n${more}END:VEVENT\r\n`;
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//endue//look//EN\r\n${[
    event("a", ":20261030T010000Z", ":20261030T020000Z", "Design review", "LOCATION:Room 4\r\n"),
    event("b", ":20261030T050000Z", ":20261030T060000Z", "Lunch with Mina"),
    event("c", ";VALUE=DATE:20261029", ";VALUE=DATE:20261030", "Release day"),
    event(
      "d",
      ":20261026T003000Z",
      ":20261026T004500Z",
      "Standup",
      "RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR\r\n",
    ),
    event("e", ":20261102T070000Z", ":20261102T083000Z", "Quarterly planning"),
  ].join("")}END:VCALENDAR\r\n`;
}

/** A saved page, a link file and a feed. */
function webFiles() {
  return {
    "~/Saved/welcome.html":
      "<!doctype html><title>Welcome</title><h1>Welcome to the desk</h1><p>A saved page, drawn safely.</p>",
    "~/Saved/endue.url": "[InternetShortcut]\r\nURL=https://endue.ai/design\r\n",
    "~/Saved/news.rss": `<?xml version="1.0"?><rss version="2.0"><channel><title>Desk notes</title><link>https://endue.ai/</link>${[
      ["One icon set", "Every page draws from the same icons."],
      ["Text that reads", "UI text is 14px in the text colour."],
    ]
      .map(
        ([t, d]) =>
          `<item><title>${t}</title><link>https://endue.ai/</link><description>${d}</description><pubDate>Fri, 30 Oct 2026 09:00:00 GMT</pubDate></item>`,
      )
      .join("")}</channel></rss>`,
  };
}

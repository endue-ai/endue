// LK-06 (#1470): the file and document apps read as one product. Each page opens with its file in a
// 962×680 window, in light and dark: it opens with `.desk-header`, its UI text is 14px, its
// toolbars draw icons from the set (no SVG of their own), and the documents, sheets, slides and
// reader apps keep a person's page on `.desk-paper`, Ink's light page, when the desk is Stone. The
// page holds at 360 px wide. The pictures go to the test's output folder, the window's frame only.
import { readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { epub } from "../../../apps/reader/tests/build/books";
import { chromium } from "./chromium";
import { DESK, openShell } from "./shell-helpers";

// The reader's and the knowledge base's pages are served by this test (below), not from the
// fixture server's loopback address, so their frames may reach it: no local network check.
test.use({
  viewport: DESK,
  deviceScaleFactor: 1,
  launchOptions: {
    ...chromium.launchOptions,
    args: [
      "--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessRespectPreflightResults",
    ],
  },
});

const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const SCHEMES = ["light", "dark"] as const;

const run = (page: Page, id: string, args?: unknown) =>
  page.evaluate(([id, args]) => window.__shell.desk.runtime.commands.run(id as string, args), [
    id,
    args,
  ] as const);

/**
 * The shell page installs the file viewers (?viewers=1); the reader and the knowledge base have no
 * fixture page of their own, so this test adds them to its list (in the page's script, bundles.ts) and
 * serves their folders as the fixture server serves the others' (vite.config.ts), under the app
 * frames' content policy.
 */
async function withReaderAndKnowledge(page: Page): Promise<void> {
  await page.route("**/_bundle/shell/shell.js", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /VIEWERS\s*:\s*\[\]/,
      '[...VIEWERS, "endue.reader", "endue.knowledge"] : []',
    );
    await route.fulfill({ response, body });
  });
  const csp = readFileSync(join(REPO, "crates/desk-web/src/app-csp.txt"), "utf8").trim();
  const types: Record<string, string> = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".wasm": "application/wasm",
  };
  await page.route(
    (url) => /^\/(apps\/)?endue\.(reader|knowledge)\//.test(url.pathname),
    async (route) => {
      const url = new URL(route.request().url());
      const [, , app = "", path = ""] =
        /^\/(apps\/)?endue\.(reader|knowledge)\/(.+)$/.exec(url.pathname) ?? [];
      const file = join(REPO, "apps", app, path);
      let body: Buffer;
      try {
        body = readFileSync(file);
      } catch {
        await route.fulfill({ status: 404 });
        return;
      }
      const sources = `http://127.0.0.1:${url.port} http://localhost:${url.port} http://*.localhost:${url.port}`;
      await route.fulfill({
        body,
        headers: {
          "Content-Type": types[extname(file)] ?? "application/octet-stream",
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "no-store",
          ...(extname(file) === ".html"
            ? { "Content-Security-Policy": csp.replaceAll("{sources}", sources) }
            : {}),
        },
      });
    },
  );
}

/** Put a file on the fixture's disk: an app's own fixture, fetched from the fixture server. */
function fixture(page: Page, path: string, from: string): Promise<void> {
  return page.evaluate(
    async ([path, from]) => {
      const bytes = new Uint8Array(await (await fetch(from)).arrayBuffer());
      let binary = "";
      for (let at = 0; at < bytes.length; at += 0x8000)
        binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
      window.__shell.files[path] = `data:application/octet-stream;base64,${btoa(binary)}`;
    },
    [path, from] as const,
  );
}

/** Put text or bytes made here on the fixture's disk. */
function file(page: Page, path: string, content: string | Uint8Array, type = "text/plain") {
  const data = Buffer.from(content).toString("base64");
  return page.evaluate(
    ([path, url]) => {
      window.__shell.files[path] = url;
    },
    [path, `data:${type};base64,${data}`] as const,
  );
}

/** The window of `app` (its newest), as the shell names it, and its frame. */
async function windowOf(page: Page, app: string): Promise<{ id: string; iframe: Locator }> {
  const section = page.locator(`section.surface[data-surface^="${app}"]`).last();
  await expect(section).toBeVisible();
  const id = (await section.getAttribute("data-surface")) ?? app;
  return { id, iframe: page.locator(`.desk-surface[data-surface="${id}"] iframe`) };
}

type Shown = { id: string; iframe: Locator };
type Page_ = {
  app: string;
  page: string;
  open(page: Page): Promise<Shown>;
  /** What shows once the page has its content. */
  ready: string;
  /** The person's document, which keeps the paper's light page in the dark (LK-03). */
  paper?: string;
};

const byHand = (app: string) => async (page: Page) => {
  await run(page, "desk.apps.open", { app });
  return windowOf(page, app);
};
const opened = (app: string, path: string) => async (page: Page) => {
  await run(page, "desk.files.open", { path });
  return windowOf(page, app);
};

const PAGES: Page_[] = [
  {
    app: "endue.explorer",
    page: "tree",
    open: byHand("endue.explorer"),
    ready: "#tree [role=treeitem]",
  },
  {
    app: "endue.notes",
    page: "note",
    open: async (page) => {
      await file(
        page,
        "~/Notes/plan.md",
        "# Plan\n\nThe file apps read as one product.\n\n- Text at 14px\n- Icons from the set\n",
      );
      return opened("endue.notes", "~/Notes/plan.md")(page);
    },
    ready: "#note-name:not(:empty)",
  },
  {
    app: "endue.docs",
    page: "document",
    open: async (page) => {
      await fixture(page, "~/Documents/rich.docx", "/apps/endue.docs/tests/fixtures/rich.docx");
      return opened("endue.docs", "~/Documents/rich.docx")(page);
    },
    ready: ".page",
    paper: ".page",
  },
  { app: "endue.docs", page: "empty", open: byHand("endue.docs"), ready: "#open-file" },
  {
    app: "endue.sheets",
    page: "sheet",
    open: async (page) => {
      await fixture(
        page,
        "~/Documents/budget.xlsx",
        "/apps/endue.sheets/tests/fixtures/budget.xlsx",
      );
      return opened("endue.sheets", "~/Documents/budget.xlsx")(page);
    },
    ready: "#grid-layer .cell",
    paper: "#grid-layer",
  },
  { app: "endue.sheets", page: "empty", open: byHand("endue.sheets"), ready: "#open-file" },
  {
    app: "endue.slides",
    page: "deck",
    open: async (page) => {
      await fixture(
        page,
        "~/Documents/sample.pptx",
        "/apps/endue.slides/tests/fixtures/sample.pptx",
      );
      return opened("endue.slides", "~/Documents/sample.pptx")(page);
    },
    ready: "#slide-frame > *",
    paper: "#slide-frame",
  },
  { app: "endue.slides", page: "empty", open: byHand("endue.slides"), ready: "#open-file" },
  {
    app: "endue.reader",
    page: "book",
    open: async (page) => {
      await file(page, "~/Documents/two-roads.epub", epub(3), "application/epub+zip");
      return opened("endue.reader", "~/Documents/two-roads.epub")(page);
    },
    ready: "#chapter:not([hidden])",
    paper: "#chapter",
  },
  { app: "endue.reader", page: "empty", open: byHand("endue.reader"), ready: "#empty" },
  {
    app: "endue.images",
    page: "image",
    open: opened("endue.images", "~/Documents/photo.jpg"),
    ready: "#pane-a img, #pane-a canvas",
  },
  { app: "endue.images", page: "empty", open: byHand("endue.images"), ready: "#open-file" },
  {
    app: "endue.image-studio",
    page: "image",
    open: async (page) => {
      const shown = await byHand("endue.image-studio")(page);
      await run(page, "endue.image-studio.open", { path: "~/Documents/photo.jpg" });
      return shown;
    },
    ready: "#bitmap:not([hidden])",
  },
  { app: "endue.image-studio", page: "empty", open: byHand("endue.image-studio"), ready: "#empty" },
  {
    app: "endue.player",
    page: "audio",
    open: async (page) => {
      await fixture(page, "~/Music/tone.ogg", "/apps/endue.player/tests/fixtures/tone.ogg");
      return opened("endue.player", "~/Music/tone.ogg")(page);
    },
    ready: "#transport:not([hidden])",
  },
  { app: "endue.player", page: "empty", open: byHand("endue.player"), ready: "#open-file" },
  {
    app: "endue.archives",
    page: "archive",
    open: async (page) => {
      await fixture(
        page,
        "~/Documents/methods.zip",
        "/apps/endue.archives/tests/fixtures/methods.zip",
      );
      return opened("endue.archives", "~/Documents/methods.zip")(page);
    },
    ready: "#tree [role=treeitem]",
  },
  { app: "endue.archives", page: "empty", open: byHand("endue.archives"), ready: "#open-file" },
  { app: "endue.knowledge", page: "start", open: byHand("endue.knowledge"), ready: "#app > *" },
];

/** Every size a page sets on visible text, by the element's tag and class, below 14px. */
const smallText = (frame: Locator) =>
  frame.evaluate((html) => {
    const doc = html.ownerDocument;
    const small: string[] = [];
    const dense = doc.querySelectorAll("[data-look-dense]");
    // 11 px is for count badges, rail labels and axes (type-lint's exceptions, by the same names).
    const label =
      '[class*="badge"], [class*="count"], [class*="rail"], [id*="rail"], [class*="axis"]';
    for (const el of doc.querySelectorAll("body *")) {
      if (!(el instanceof HTMLElement) || el.closest(`svg, .desk-paper, canvas, ${label}`))
        continue;
      if ([...dense].some((d) => d.contains(el))) continue;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());
      if (!own || el.getClientRects().length === 0) continue;
      const style = getComputedStyle(el);
      const px = Number.parseFloat(style.fontSize);
      if (px < 12) small.push(`${el.tagName.toLowerCase()}#${el.id}.${el.className} ${px}px`);
    }
    return small;
  });

for (const shown of PAGES)
  test(`${shown.app} ${shown.page}: a header, the text roles, the set's icons, paper and 360 px`, async ({
    page,
  }, info) => {
    await withReaderAndKnowledge(page);
    test.setTimeout(90_000);
    await openShell(page, "?files=1&viewers=1&apps=1&imageStudio=1&lang=en");
    await page.evaluate(() => window.__shell.desk.runtime.apps?.ready);
    const { id, iframe } = await shown.open(page);
    const frame = iframe.contentFrame();
    await expect(frame.locator(shown.ready).first()).toBeVisible({ timeout: 20_000 });
    const html = frame.locator("html");
    for (const scheme of SCHEMES) {
      await page.evaluate(
        ([id, scheme]) => {
          window.__shell.desk.runtime.settings.set("desk.theme.scheme", scheme);
          return window.__shell.wm.place(id, { x: 200, y: 100, w: 962, h: 680 });
        },
        [id, scheme] as const,
      );
      await expect(html).toHaveAttribute("data-scheme", scheme);
      await expect.poll(() => html.evaluate(() => innerWidth)).toBe(960);
      await page.waitForTimeout(250);
      await iframe.screenshot({
        path: info.outputPath(`${shown.app.slice(6)}-${shown.page}-${scheme}.png`),
      });
      if (shown.paper && scheme === "dark") {
        // The page is the paper's, Ink's light page, while the desk around it is Stone.
        const paper = frame.locator(shown.paper).first();
        await expect(paper).toBeVisible();
        const sheet = await paper.evaluate((el) => {
          const on = el.closest(".desk-paper");
          const probe = document.createElement("span");
          probe.style.color = "var(--desk-paper)";
          document.body.append(probe);
          const want = getComputedStyle(probe).color;
          probe.remove();
          return {
            on: on !== null,
            background: on ? getComputedStyle(on).backgroundColor : "",
            want,
          };
        });
        expect(sheet.on, "the document sits on .desk-paper").toBe(true);
        expect(sheet.background).toBe(sheet.want);
        const [r = 0, g = 0, b = 0] = sheet.background.match(/[\d.]+/g)?.map(Number) ?? [];
        expect((r + g + b) / 3, "the paper stays light in the dark").toBeGreaterThan(200);
      }
    }
    // The page opens with the design system's header: a title, then its actions.
    const header = frame.locator("body .desk-header").first();
    await expect(header).toBeVisible();
    await expect(header.locator(".desk-header-title")).toBeVisible();
    // The header and its toolbars draw icons from the set (<desk-icon>, whose SVG lives in its
    // shadow root): no SVG of their own in the page's markup.
    expect(await header.evaluate((el) => el.querySelectorAll("svg").length)).toBe(0);
    // UI text is 14px, secondary text 12px: nothing under 12px outside a dense view or the document.
    expect(await smallText(html)).toEqual([]);
    expect(await frame.locator("body").evaluate((b) => getComputedStyle(b).fontSize)).toBe("14px");
    // At 360 px wide the page holds: nothing makes it scroll sideways.
    await page.evaluate(
      (id) => window.__shell.wm.place(id, { x: 200, y: 100, w: 362, h: 680 }),
      id,
    );
    await expect.poll(() => html.evaluate(() => innerWidth)).toBe(360);
    expect(await html.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    expect(await frame.locator("body").evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(
      true,
    );
  });

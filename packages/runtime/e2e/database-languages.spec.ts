// endue.database in other languages (ADR 0458): an open window follows a change of language with what
// was typed, the rows it shows and a half-filled form, and its words fit in German, Japanese and
// Korean at its usual size and 360 px wide.
import { expect, type Frame, type Page, test } from "@playwright/test";

const SIZES = [
  { width: 1200, height: 760 },
  { width: 360, height: 640 },
];
const iframe = (page: Page) => page.locator('[data-surface="endue.database"] iframe');

test.use({ timezoneId: "UTC", viewport: { width: 1280, height: 900 } });

/** endue.database at `size` on the fixture page. */
async function open(page: Page, size: { width: number; height: number }) {
  await page.goto("/database.html");
  await page.waitForFunction(() => window.__desk !== undefined);
  await page.evaluate(() => window.__desk.runtime.apps?.ready);
  await page.evaluate(() =>
    window.__desk.runtime.commands.run("desk.apps.open", { app: "endue.database" }),
  );
  await expect(iframe(page)).toBeVisible();
  await iframe(page).evaluate((el, { width, height }) => {
    el.style.cssText += `;position:fixed!important;inset:0 auto auto 0;width:${width}px!important;height:${height}px!important`;
  }, size);
  const frame = await (await iframe(page).elementHandle())?.contentFrame();
  if (!frame) throw new Error("no endue.database frame");
  await expect(frame.locator("#tree [role=treeitem]").first()).toContainText("fixture");
  return frame;
}

/** Start a command; one that waits on its dialog is not waited for. */
const start = (page: Page, id: string, args: Record<string, unknown> = {}) =>
  page.evaluate(
    ([id, args]) => {
      window.__desk.runtime.commands.run(`endue.database.${id}`, args).catch(() => undefined);
    },
    [id, args] as const,
  );

const type = (frame: Frame, sql: string) =>
  frame.locator("#editor").evaluate((el, sql) => {
    (el as HTMLTextAreaElement).value = sql;
    el.dispatchEvent(new InputEvent("input", { bubbles: true }));
  }, sql);

/** The editor's text, through the console's textarea handle. */
const text = (frame: Frame) =>
  frame.evaluate(() => (document.getElementById("editor") as HTMLTextAreaElement).value);

/** The texts and controls that something hides a part of: the page's edge, a box that clips. What a
    box scrolls to, the rows, the code and what is cut with an ellipsis on purpose are not counted. */
const cut = (frame: Frame) =>
  frame.evaluate(() => {
    const found = new Set<string>();
    const look = (el: Element, box: DOMRect, what: string) => {
      let hidden = box.left < -1 || box.right > innerWidth + 1;
      for (let at: Element | null = el; at && at !== document.body; at = at.parentElement) {
        const within = at.getBoundingClientRect();
        const style = getComputedStyle(at);
        if (within.width <= 2 || within.height <= 2 || style.textOverflow === "ellipsis") return;
        const scrolls = /auto|scroll/.test(style.overflowX) && at.scrollWidth > at.clientWidth;
        if (scrolls && !at.matches(".desk-dialog-body, #panel-box")) return;
        if (
          style.overflowX !== "visible" &&
          (box.left < within.left - 1 || box.right > within.right + 1)
        )
          hidden = true;
      }
      if (hidden) found.add(`${el.id || el.className || el.tagName}: ${what}`);
    };
    const seen = (el: Element | null) =>
      el?.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      !el.closest("#tree, footer, [role=gridcell], .cm-editor, svg, pre");
    for (const el of document.querySelectorAll("input, select, button"))
      if (seen(el)) look(el, el.getBoundingClientRect(), "control");
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const text = node.textContent?.trim();
      const parent = node.parentElement;
      if (!text || !parent || !seen(parent)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      look(parent, range.getBoundingClientRect(), text);
      // A word told apart letter by letter, one under another.
      if (range.getBoundingClientRect().width < 14 && range.getClientRects().length > 2)
        found.add(`${parent.id || parent.className}: ${text} (in a column)`);
    }
    return [...found];
  });

const say = (page: Page, lang: string) =>
  page.evaluate((lang) => window.__desk.runtime.settings.set("desk.language", lang), lang);

/** Each view: its name, how it opens, and what stands once it has. */
const VIEWS: [string, (page: Page, frame: Frame) => Promise<unknown>, string][] = [
  [
    "rows",
    async (page, frame) => {
      await start(page, "open-table", { connection: "fixture", schema: "main", table: "people" });
      await expect(frame.locator("#result [role=gridcell]").first()).toBeVisible();
      await start(page, "add-row");
    },
    "#changes",
  ],
  [
    "plan",
    async (page, frame) => {
      await start(page, "console", { connection: "fixture-pg" });
      await expect(frame.locator("#title")).toHaveText("fixture-pg");
      await type(frame, "select * from orders");
      await start(page, "explain-analyze");
    },
    ".plan-box",
  ],
  ["new connection", (page) => start(page, "new-connection"), "#form"],
  ["activity", (page) => start(page, "activity", { connection: "warehouse" }), ".activity table"],
  ["audit", (page) => start(page, "agent-audit", { connection: "fixture" }), ".audit"],
  [
    "maintenance",
    (page) =>
      start(page, "maintenance", { connection: "warehouse", schema: "public", table: "orders" }),
    ".maint-options",
  ],
  [
    "privileges",
    (page) => start(page, "privileges", { connection: "fixture-pg" }),
    ".privileges table",
  ],
  [
    "search",
    (page) => start(page, "search-data", { connection: "ledger", value: "ada" }),
    ".search-form",
  ],
  [
    "source",
    (page) => start(page, "search-source", { connection: "ledger", text: "select" }),
    ".src-form",
  ],
  [
    "table",
    (page) =>
      start(page, "change-table", { connection: "fixture-pg", schema: "public", name: "people" }),
    ".td-tabs",
  ],
  [
    "diagram",
    (page) => start(page, "er-diagram", { connection: "depot", schema: "public" }),
    ".er-box",
  ],
  ["overview", (page) => start(page, "overview", { connection: "reports" }), ".overview table"],
  ["backup", (page) => start(page, "backup", { connection: "warehouse" }), ".backup-form"],
];

for (const [lang, locale] of [
  ["de", "de-DE"],
  ["ja", "ja-JP"],
  ["ko", "ko-KR"],
] as const)
  test.describe(lang, () => {
    test.use({ locale });
    for (const size of SIZES)
      test(`fits ${size.width}x${size.height}`, async ({ page }, info) => {
        test.slow();
        const frame = await open(page, size);
        await expect.poll(() => frame.evaluate(() => document.documentElement.lang)).toBe(lang);
        for (const [name, show, ready] of VIEWS) {
          await show(page, frame);
          await expect(frame.locator(ready).first()).toBeVisible();
          await iframe(page).screenshot({ path: info.outputPath(`${name}.png`) });
          expect.soft(await cut(frame), name).toEqual([]);
          if (name === "new connection") await frame.locator("#form-cancel").dispatchEvent("click");
        }
      });
  });

test.describe("a change of language", () => {
  test.use({ locale: "en-US" });
  test("an open window follows it with its SQL, its rows and a half-filled form", async ({
    page,
  }, info) => {
    const frame = await open(page, SIZES[0] as (typeof SIZES)[0]);
    await start(page, "console", { connection: "fixture" });
    await expect(frame.locator("#title")).toHaveText("fixture");
    await type(frame, "select * from people");
    await start(page, "run");
    const cells = frame.locator("#result [role=gridcell]");
    await expect(cells.first()).toBeVisible();
    const rows = await cells.allTextContents();
    await type(frame, "select * from people where Run");
    await start(page, "new-connection");
    const form = frame.locator("#form");
    await form.locator("#f-name").fill("Cancel");
    await form.locator("#f-host").fill("db.example");
    const save = form.locator("[type=submit]");
    for (const [lang, title, saves] of [
      ["ko", "새 연결", "저장"],
      ["de", "Neue Verbindung", "Speichern"],
      ["en", "New connection", "Save"],
    ] as const) {
      await say(page, lang);
      await expect(form.locator("#form-title")).toHaveText(title);
      await expect(save).toHaveText(saves);
      await expect(form.locator("#f-name")).toHaveValue("Cancel");
      await expect(form.locator("#f-host")).toHaveValue("db.example");
      expect(await text(frame)).toBe("select * from people where Run");
      expect(await cells.allTextContents()).toEqual(rows);
      expect(await cut(frame)).toEqual([]);
      await iframe(page).screenshot({ path: info.outputPath(`${lang}.png`) });
    }
  });
});

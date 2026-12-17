import { expect, type Page, test } from "@playwright/test";
import { DESK, openApps, openShell, step } from "./shell-helpers";

// The desk tidies windows (ADR 0803) on the real desk: a window that opens over the one in use
// is put beside it with a line that offers Undo; "tidy", "only this one" and "as before" lay the
// windows out, put the others in the drawer and bring everything back.
test.use({ viewport: DESK });

const NOTES = "endue.notes";
const TERMINAL = "endue.terminal";
const surface = (page: Page, id: string) => page.locator(`section.surface[data-surface="${id}"]`);
const status = (page: Page) => page.locator("footer.desk-status");

type Rect = { x: number; y: number; w: number; h: number };

/** Where the windows of the desktop in front are, and which the drawer holds. */
const desk = (page: Page) =>
  page.evaluate(() => {
    const s = window.__shell.desk.store.get();
    const rects: Record<string, { x: number; y: number; w: number; h: number }> = {};
    for (const w of s.wm.windows[s.wm.here] ?? []) rects[w.id] = { x: w.x, y: w.y, w: w.w, h: w.h };
    return {
      rects,
      away: s.drawer.filter((i) => i.kind === "surface").map((i) => i.placement?.id),
      focused: s.focused,
    };
  });

const shared = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

const run = (page: Page, command: string, args?: unknown) =>
  page.evaluate(
    ([command, args]) =>
      void window.__shell.desk.runtime.commands.run(command as string, args).catch(() => undefined),
    [command, args] as const,
  );

/** The desk with the person's notes in use at the left, and the setting as `mode`. */
async function open(page: Page, mode: "off" | "ask" | "tell") {
  const init = encodeURIComponent(JSON.stringify({ "desk.windows.making-room": mode }));
  await openShell(page, `?apps=1&lang=en&init=${init}`);
  await openApps(page, NOTES);
  await expect
    .poll(() => page.evaluate(() => window.__shell.desk.runtime.commands.has("endue.terminal.new")))
    .toBe(true);
  await expect(surface(page, NOTES)).toBeVisible();
  await page.evaluate((id) => window.__shell.wm.place(id, { x: 96, y: 96, w: 620, h: 520 }), NOTES);
  await surface(page, NOTES).locator(".surface-head, header").first().click();
  await step(page, 16);
}

test("a window that opens over the one in use is put beside it, and Undo puts it back", async ({
  page,
}) => {
  await open(page, "tell");
  await run(page, "endue.terminal.new");
  await expect(surface(page, TERMINAL)).toBeVisible();
  await expect
    .poll(async () => {
      const { rects } = await desk(page);
      return rects[TERMINAL] && rects[NOTES] ? shared(rects[TERMINAL], rects[NOTES]) : -1;
    })
    .toBe(0);
  const beside = (await desk(page)).rects[TERMINAL] as Rect;
  // At the right of the notes, level with their top; the notes did not move.
  expect(beside.x).toBe(96 + 620 + 12);
  expect(beside.y).toBe(96);
  expect((await desk(page)).rects[NOTES]).toEqual({ x: 96, y: 96, w: 620, h: 520 });
  await expect(status(page).locator(".desk-status-text")).toHaveText(
    "Put “Terminal” beside “Notes”",
  );

  await status(page).locator(".desk-status-action", { hasText: "Undo" }).click();
  await expect
    .poll(async () => {
      const { rects } = await desk(page);
      return shared(rects[TERMINAL] as Rect, rects[NOTES] as Rect);
    })
    .toBeGreaterThan(0);
  await expect(status(page).locator(".desk-status-action")).toHaveCount(0);
});

test("the line asks first when the person wants that, and goes by itself", async ({ page }) => {
  await open(page, "ask");
  await run(page, "endue.terminal.new");
  await expect(surface(page, TERMINAL)).toBeVisible();
  await expect(status(page).locator(".desk-status-text")).toHaveText(
    "“Terminal” and “Notes” overlap",
  );
  const before = (await desk(page)).rects;
  expect(shared(before[TERMINAL] as Rect, before[NOTES] as Rect)).toBeGreaterThan(0);
  // It passes: a few seconds later the line is the desk's own again.
  await step(page, 6_100);
  await expect(status(page).locator(".desk-status-action")).toHaveCount(0);
  await expect(status(page)).not.toContainText("overlap");
});

test("tidy, only this one and as before, typed in the talk line", async ({ page }) => {
  await open(page, "off");
  await run(page, "endue.terminal.new");
  await expect(surface(page, TERMINAL)).toBeVisible();
  await step(page, 32);
  const first = (await desk(page)).rects;
  expect(shared(first[TERMINAL] as Rect, first[NOTES] as Rect)).toBeGreaterThan(0);

  // "tidy windows": no overlap, the window in use the larger.
  await page.locator("#composer-input").focus();
  await page.keyboard.type("tidy windows");
  await expect(page.getByRole("option").first().locator(".composer-label")).toContainText(
    "Tidy windows",
  );
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => {
      const { rects } = await desk(page);
      return shared(rects[TERMINAL] as Rect, rects[NOTES] as Rect);
    })
    .toBe(0);
  const tidy = await desk(page);
  const inUse = tidy.focused === NOTES ? NOTES : TERMINAL;
  const other = inUse === NOTES ? TERMINAL : NOTES;
  expect((tidy.rects[inUse] as Rect).w).toBeGreaterThan((tidy.rects[other] as Rect).w);

  // Only the window in use: the other goes into the drawer.
  await run(page, "desk.windows.feature");
  await expect.poll(async () => (await desk(page)).away).toEqual([other]);
  await expect(surface(page, other)).toHaveCount(0);

  // As before, twice: the drawer gives it back, then every window is where it opened.
  await run(page, "desk.windows.restore-arrangement");
  await expect.poll(async () => (await desk(page)).away).toEqual([]);
  expect((await desk(page)).rects).toEqual(tidy.rects);
  await run(page, "desk.windows.restore-arrangement");
  await expect.poll(async () => (await desk(page)).rects).toEqual(first);
});

import { expect, type Page, test } from "@playwright/test";
import { DESK, openApps, openShell, step } from "./shell-helpers";

// When the windows pile up, the desk offers to lay them out (ADR 0814), on the real desk: four
// windows over one another hide three, and a while after the last opened the status line asks
// whether to put them side by side; "Side by side" lays them out with Undo and "Don't ask next
// time", "Leave them" leaves them.
test.use({ viewport: DESK });

const MANY = ["test.many-1", "test.many-2", "test.many-3", "test.many-4"];
const surface = (page: Page, id: string) => page.locator(`section.surface[data-surface="${id}"]`);
const status = (page: Page) => page.locator("footer.desk-status");

type Rect = { x: number; y: number; w: number; h: number };
const shared = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** Where the four windows are on the canvas. */
const rects = (page: Page) =>
  page.evaluate((ids) => {
    const s = window.__shell.desk.store.get();
    const all = s.wm.windows[s.wm.here] ?? [];
    return ids.map((id) => {
      const w = all.find((p) => p.id === id);
      return w ? { x: w.x, y: w.y, w: w.w, h: w.h } : { x: 0, y: 0, w: 0, h: 0 };
    });
  }, MANY);

/** Whether any two of the four windows overlap. */
const overlap = async (page: Page) => {
  const all = await rects(page);
  return all.some((a, i) => all.slice(i + 1).some((b) => shared(a, b) > 0));
};

/** The four windows open over one another, and the while after passes. */
async function pile(page: Page, lang = "en") {
  const init = encodeURIComponent(JSON.stringify({ "desk.windows.piling": "ask" }));
  await openShell(page, `?testApps=1&many=4&lang=${lang}&init=${init}`);
  await openApps(page, ...MANY);
  for (const id of MANY) await expect(surface(page, id)).toBeVisible();
  await page.evaluate((ids) => {
    ids.forEach((id, i) => {
      window.__shell.wm.place(id, { x: 160 + 36 * i, y: 96 + 36 * i, w: 640, h: 480 });
    });
  }, MANY);
  await step(page, 1_600);
}

test("a pile is offered side by side, laid out on the person's word, and Undo puts it back", async ({
  page,
}) => {
  await pile(page);
  await expect(status(page).locator(".desk-status-text")).toHaveText(
    "3 windows are hidden. Put them side by side?",
  );
  const before = await rects(page);
  await status(page).locator(".desk-status-action", { hasText: "Side by side" }).click();
  await expect.poll(() => overlap(page)).toBe(false);
  await expect(status(page).locator(".desk-status-text")).toHaveText(
    /^Put \d+ windows side by side$/,
  );
  await expect(status(page).locator(".desk-status-action")).toHaveText([
    "Undo",
    "Don't ask next time",
  ]);
  await status(page).locator(".desk-status-action", { hasText: "Undo" }).click();
  await expect.poll(() => rects(page)).toEqual(before);
});

test("Leave them leaves the pile, and the line goes", async ({ page }) => {
  await pile(page);
  const before = await rects(page);
  await status(page).locator(".desk-status-action", { hasText: "Leave them" }).click();
  await expect(status(page).locator(".desk-status-action")).toHaveCount(0);
  expect(await rects(page)).toEqual(before);
});

test("the line in Korean", async ({ page }) => {
  await pile(page, "ko");
  await expect(status(page).locator(".desk-status-text")).toHaveText(
    "창 3개가 가려져 있어요. 나란히 놓을까요?",
  );
  await expect(status(page).locator(".desk-status-action")).toHaveText(["나란히", "그대로"]);
});

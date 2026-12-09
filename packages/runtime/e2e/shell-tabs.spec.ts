// A window's tabs (ADR 0270): the shell fixture with ?testApps=1, whose test apps open in the
// shell's windows. The window menu's New tab opens another window of the window's app (ADR 0212)
// as a tab of that window: a page of its own, shown one at a time under the strip of tabs, and
// never a window of its own. Which tab a window takes is desk-wm's (crates/desk-wm/tests/tabs.rs).
import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell, sideBySide, windowMenu } from "./shell-helpers";

test.use({ viewport: DESK });

const COUNTER = "test.counter";
const HELLO = "example.hello-ui";
const SECOND = `${COUNTER}@2`;
const window_ = (page: Page, id = COUNTER) => page.locator(`section.surface[data-surface="${id}"]`);
const inner = (page: Page, id = COUNTER) => page.locator(`.desk-surface[data-surface="${id}"]`);
const frame = (page: Page, id = COUNTER) =>
  page.frameLocator(`.desk-surface[data-surface="${id}"] iframe`);
const tabs = (page: Page) => window_(page).locator("[data-tab]");
const shown = (page: Page) => window_(page).locator('[data-tab][aria-selected="true"]');
/** New tab, a row of the window's menu (ADR 0255). */
const newTab = async (page: Page) =>
  (await windowMenu(page, COUNTER)).getByRole("menuitem", { name: /New tab/ }).click();

test.describe("a window's tabs", () => {
  test.beforeEach(async ({ page }) => {
    await openShell(page, "?testApps=1&lang=en");
    await page.evaluate(() => window.__shell.desk.runtime.apps?.ready);
    await expect(frame(page).getByRole("button")).toBeVisible();
    await sideBySide(page, [COUNTER, HELLO]);
  });

  test("a new tab is another window of the app, in the same window", async ({ page }) => {
    await expect(window_(page).locator(".tab-strip")).toBeHidden();
    await newTab(page);
    await expect(tabs(page)).toHaveCount(2);
    await expect(window_(page).locator(".tab-strip")).toBeVisible();
    await expect(shown(page)).toHaveAttribute("data-tab", "p2");
    // A page of its own, where the first one was; the first is out of sight, not gone.
    await expect(frame(page, SECOND).getByRole("button")).toBeVisible();
    await expect(inner(page)).toBeHidden();
    await expect(inner(page)).toHaveCount(1);
    // The app's second window is that tab: no window of its own opens for it.
    await expect(window_(page, SECOND)).toHaveCount(0);
    await expect(page.locator("section.surface")).toHaveCount(2);
  });

  test("a press on a tab shows it, and its page is the one that was there", async ({ page }) => {
    const button = frame(page).getByRole("button");
    await button.click();
    const counted = await button.textContent();
    await newTab(page);
    await expect(frame(page, SECOND).getByRole("button")).toBeVisible();
    await tabs(page).first().click();
    await expect(shown(page)).toHaveAttribute("data-tab", "p1");
    await expect(inner(page)).toBeVisible();
    await expect(inner(page, SECOND)).toBeHidden();
    // Never loaded again: it still shows what it counted.
    await expect(button).toHaveText(counted ?? "");
    // The keys step through the tabs too.
    await page.evaluate(() => window.__shell.desk.runtime.commands.run("desk.display.next-tab"));
    await expect(shown(page)).toHaveAttribute("data-tab", "p2");
  });

  test("dragging a tab out gives its running page a window of its own", async ({ page }) => {
    await newTab(page);
    const button = frame(page, SECOND).getByRole("button");
    await button.click();
    const count = frame(page, SECOND).getByTestId("count");
    await expect(count).toHaveText("1");
    const tab = tabs(page).last();
    const box = await tab.boundingBox();
    if (!box) throw new Error("Tab was not laid out");
    const start = { x: box.x + 20, y: box.y + box.height / 2 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 16, start.y, { steps: 4 });
    await page.mouse.up();
    await expect(tabs(page)).toHaveCount(2);

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 110, start.y + 100, { steps: 8 });
    await page.mouse.up();

    const detached = page.locator("section.surface.is-focused");
    await expect(detached).not.toHaveAttribute("data-surface", COUNTER);
    await expect(detached.locator(`[data-view="app:${SECOND}"]`)).toBeVisible();
    await expect(window_(page).locator(".tab-strip")).toBeHidden();
    await expect(detached.locator(".tab-strip")).toBeHidden();
    await expect(count).toHaveText("1");
  });

  test("⌘N from inside an app opens a separate window of that app", async ({ page }) => {
    const other = `${HELLO}@2`;
    await frame(page, HELLO).getByRole("button", { name: "Count" }).click();
    await page.keyboard.press("Meta+n");
    await expect(window_(page, other)).toHaveClass(/is-focused/);
    await expect(frame(page, other).getByTestId("count")).toHaveText("0");
    await expect(frame(page, HELLO).getByTestId("count")).toHaveText("1");
    await expect(tabs(page)).toHaveCount(1);
  });

  test("closing a tab closes its page alone, and the last tab leaves no strip", async ({
    page,
  }) => {
    await newTab(page);
    await expect(frame(page, SECOND).getByRole("button")).toBeVisible();
    await window_(page).locator('[data-tab="p2"] .tab-close').click();
    await expect(tabs(page)).toHaveCount(1);
    await expect(window_(page).locator(".tab-strip")).toBeHidden();
    await expect(inner(page, SECOND)).toHaveCount(0);
    await expect(inner(page)).toBeVisible();
    await expect(frame(page).getByRole("button")).toBeVisible();
  });
});

// A window's own keys (ADR 0777), on the shell fixture with ?testApps=1 (a Mac desk): ⌘T opens a
// tab of the window's app, ⌘1 and ⌘9 show a tab by its place, ⇧⌘] steps, ⇧⌘W closes the window
// with its tabs, and the window menu's Change shortcuts… opens Settings › Keyboard at its group,
// where each of them can be changed.
import { expect, type Page, test } from "@playwright/test";
import { DESK, openApps, openShell, sideBySide, windowMenu } from "./shell-helpers";

test.use({ viewport: DESK });

const COUNTER = "test.counter";
const HELLO = "example.hello-ui";
const window_ = (page: Page, id = COUNTER) => page.locator(`section.surface[data-surface="${id}"]`);
const frame = (page: Page, id = COUNTER) =>
  page.frameLocator(`.desk-surface[data-surface="${id}"] iframe`);
const tabs = (page: Page) => window_(page).locator("[data-tab]");
const shown = (page: Page) => window_(page).locator('[data-tab][aria-selected="true"]');

test.describe("a window's own keys", () => {
  test.beforeEach(async ({ page }) => {
    await openShell(page, "?testApps=1&lang=en");
    await openApps(page);
    await expect(frame(page).getByRole("button")).toBeVisible();
    await sideBySide(page, [COUNTER, HELLO]);
    // The counter's window in use: a press on its title.
    await window_(page).locator(".surface-name").click();
  });

  test("⌘T, ⌘1, ⌘9, ⇧⌘] and ⇧⌘W act on the window in use", async ({ page }) => {
    await page.keyboard.press("Meta+t");
    await expect(tabs(page)).toHaveCount(2);
    await expect(shown(page)).toHaveAttribute("data-tab", "p2");
    await page.keyboard.press("Meta+1");
    await expect(shown(page)).toHaveAttribute("data-tab", "p1");
    await page.keyboard.press("Meta+9");
    await expect(shown(page)).toHaveAttribute("data-tab", "p2");
    await page.keyboard.press("Meta+Shift+BracketRight");
    await expect(shown(page)).toHaveAttribute("data-tab", "p1");
    // Past its last tab ⌘3 moves nothing.
    await page.keyboard.press("Meta+3");
    await expect(shown(page)).toHaveAttribute("data-tab", "p1");
    await page.keyboard.press("Meta+Shift+w");
    await expect(window_(page)).toHaveCount(0);
    await expect(window_(page, HELLO)).toBeVisible();
  });

  test("its menu's Change shortcuts… opens Settings › Keyboard at Windows and tabs", async ({
    page,
  }) => {
    const menu = await windowMenu(page, COUNTER);
    await menu.getByRole("menuitem", { name: "Change shortcuts…" }).click();
    const settings = page.locator(".desk-settings");
    const heading = settings.locator('[data-jump="windows"]');
    await expect(heading).toHaveText("Windows and tabs");
    await expect(heading).toBeFocused();
    const group = settings.locator('[data-group="windows"]');
    const key = (command: string) => group.locator(`.key-row[data-command="${command}"] kbd`);
    await expect(key("desk.display.new-tab")).toHaveText("⌘T");
    await expect(key("desk.display.new-surface")).toHaveText("⌘N");
    await expect(key("desk.display.close-window")).toHaveText("⇧⌘W");
    await expect(key("desk.display.tab-1")).toHaveText("⌘1");
    await expect(key("desk.display.last-tab")).toHaveText("⌘9");
    // Changed here, the new key runs it.
    await group
      .locator('.key-row[data-command="desk.display.new-tab"]')
      .getByRole("button", { name: /Change/ })
      .click();
    await page.keyboard.press("Meta+Alt+t");
    await expect(key("desk.display.new-tab")).toHaveText("⌥⌘T");
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
    await window_(page).locator(".surface-name").click();
    await page.keyboard.press("Meta+Alt+t");
    await expect(tabs(page)).toHaveCount(2);
  });
});

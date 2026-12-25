// An app whose window the person closed keeps its commands and keys (#565): they stay in the
// talk line's list, where the desk is searched (ADR 0732), and running one opens the window again. The fixture's terminal (shell.html?apps=1) is
// the counter's page under the terminal's id, with its two commands and its key Mod+Shift+T (⌘ on the shell).
import { expect, type Page, test } from "@playwright/test";
import { DESK, openApps, openShell } from "./shell-helpers";

test.use({ viewport: DESK });

const ID = "endue.terminal";
const window_ = (page: Page) => page.locator(`section.surface[data-surface="${ID}"]`);

test.beforeEach(async ({ page }) => {
  await openShell(page, "?apps=1&lang=en");
  await openApps(page, ID);
  await expect
    .poll(() => page.evaluate(() => window.__shell.desk.runtime.commands.has("desk.palette.open")))
    .toBe(true);
  await expect(window_(page)).toBeVisible();
  await window_(page).locator('.tool[aria-label="Close"]').click();
  await expect(window_(page)).toHaveCount(0);
});

test("a closed app's command stays in the list and opens its window", async ({ page }) => {
  // The palette's key opens the talk line, whose list is where the desk is searched.
  await page.keyboard.press("Meta+k");
  await expect(page.locator("#composer-input")).toBeFocused();
  await page.keyboard.type("New terminal");
  await expect(page.getByRole("option").first().locator(".composer-label")).toHaveText(
    "New terminal",
  );
  await page.keyboard.press("Enter");
  await expect(page.locator(".talk-pill")).toHaveAttribute("data-state", /idle|hover/);
  await expect(window_(page)).toBeVisible();
});

test("a closed app's key opens its window", async ({ page }) => {
  await page.keyboard.press("Meta+Shift+T");
  await expect(window_(page)).toBeVisible();
});

// Hey Eris (#1120, ADR 0503) in the desk's page, over a fake wake engine (`fixture/hey.ts`): the
// rail's switch turns it on, the rail shows the microphone on for Eris while she listens for her
// name, her name starts a spoken turn, and after a restart the switch is on and she listens again.
import { expect, type Page, test } from "@playwright/test";
import { openShell, step } from "./shell-helpers";

const URL = "?lang=en&persist=1&hey=1";

const listen = (page: Page) => page.locator('#desk [data-rail="listen"]');
const live = (page: Page) => page.evaluate(() => window.__shell.hey?.live ?? -1);

test("the switch, the indicator and a restart", async ({ page }) => {
  await openShell(page, URL);
  await page.evaluate(() => localStorage.clear());
  await openShell(page, URL);

  // Off by default: nothing listens.
  await expect(listen(page)).toHaveAttribute("aria-pressed", "false");
  expect(await live(page)).toBe(0);

  await listen(page).click();
  // One wake capture, shown on the rail as the microphone, on, for Eris.
  await expect.poll(() => live(page)).toBe(1);
  await expect(listen(page)).toHaveAttribute("aria-pressed", "true");
  await expect(listen(page)).toHaveAttribute("aria-label", /Eris/);

  // Her name starts a spoken turn on that capture.
  await page.evaluate(() => window.__shell.hey?.wake());
  // Her figure draws on the page's manual clock.
  await step(page, 100);
  await expect(page.locator(".eris")).toHaveAttribute("data-talk", "listening");
  await page.keyboard.press("Escape");

  // A restart: the switch is still on, and she listens for her name again.
  await page.waitForTimeout(400);
  await openShell(page, URL);
  await expect.poll(() => live(page)).toBe(1);
  await expect(listen(page)).toHaveAttribute("aria-pressed", "true");

  // Pressed again, everything stops and stays off.
  await listen(page).click();
  await expect.poll(() => live(page)).toBe(0);
  await page.waitForTimeout(400);
  await openShell(page, URL);
  expect(await live(page)).toBe(0);
  await expect(listen(page)).toHaveAttribute("aria-pressed", "false");
  await page.evaluate(() => localStorage.clear());
});

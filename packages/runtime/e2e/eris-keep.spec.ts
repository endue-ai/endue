// Kept listening (ADR 0711) in the desk's page, over the stub's sample voice: a long press on her
// starts listening and keeps it, her ring shows it, she listens again after her answer with no
// click, and a click on her ends it. A click alone is still one line.
import { expect, type Page, test } from "@playwright/test";
import { openShell, step } from "./shell-helpers";

const LONG_PRESS_MS = 500;

/** Hold the primary button on her, still, past a long press. */
async function hold(page: Page) {
  const box = await page.locator(".eris").boundingBox();
  if (!box) throw new Error("Eris is not on the page");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(LONG_PRESS_MS + 200);
  await page.mouse.up();
}

/** Step her clock until `phase`, at most `ms`. */
async function until(page: Page, phase: string, ms: number) {
  for (let t = 0; t < ms; t += 100) {
    if ((await page.locator(".eris").getAttribute("data-talk")) === phase) return;
    await step(page, 100);
  }
  await expect(page.locator(".eris")).toHaveAttribute("data-talk", phase);
}

test("a long press keeps her listening after every line, and a click ends it", async ({ page }) => {
  await openShell(page, "?lang=en");
  // The stub's microphone plays the sample voice, and its recogniser hears "Hello Eris".
  await page.evaluate(() => {
    Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
    Object.defineProperty(window, "speechSynthesis", { value: undefined, configurable: true });
    window.__shell.desk.eris.setState("heads-up");
  });
  await step(page, 16);
  const eris = page.locator(".eris");

  await hold(page);
  await step(page, 16);
  await expect(eris).toHaveAttribute("data-kept", "");
  await expect(eris).toHaveAttribute("data-talk", "listening");

  // She hears the line, answers it, and listens again with no click.
  await until(page, "speaking", 6000);
  await until(page, "listening", 15_000);
  await expect(eris).toHaveAttribute("data-kept", "");

  // A click on her ends it, and the listen in progress.
  await eris.click();
  await step(page, 16);
  await expect(eris).not.toHaveAttribute("data-kept");
  await expect(eris).not.toHaveAttribute("data-talk");
});

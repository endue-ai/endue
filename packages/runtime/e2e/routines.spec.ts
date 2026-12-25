import { expect, test } from "@playwright/test";

// endue.routines (apps/routines) on the browser stub's routines.* (fixture/routines.ts): add a
// routine in the window, Run now, and the desk's status line shows the run's answer (ADR 0500).
const SURFACE = '[data-surface="endue.routines"]';

test.use({ timezoneId: "UTC", locale: "en-US", viewport: { width: 1280, height: 900 } });

test("adds a routine and sees its notice", async ({ page }) => {
  await page.goto("/routines.html");
  await page.waitForFunction(() => window.__desk !== undefined);
  await page.evaluate(() => window.__desk.runtime.apps?.ready);
  await page.evaluate(() =>
    window.__desk.runtime.commands.run("desk.apps.open", { app: "endue.routines" }),
  );
  const iframe = page.locator(`${SURFACE} iframe`);
  await expect(iframe).toBeVisible();
  const frame = await (await iframe.elementHandle())?.contentFrame();
  if (!frame) throw new Error("no endue.routines frame");
  await expect(frame.locator("#empty")).toBeVisible();

  await frame.locator("#new").click();
  await frame.locator('[name="name"]').fill("Morning brief");
  await frame.locator('[name="line"]').fill("Tell me what is on today.");
  await frame.locator('[name="at"]').fill("09:00");
  await frame.locator('[name="allow"]').fill("endue.calendar.*");
  await frame.getByRole("button", { name: "Save routine" }).click();
  const row = frame.locator("#routine-rows li");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Morning brief");
  await expect(row).toContainText("At 09:00 on weekdays");

  await row.getByRole("button", { name: "Run now" }).click();
  await expect(page.locator(".desk-status")).toContainText(
    "Two meetings today, and no run failed overnight.",
  );
  await expect(frame.locator("#run-rows li")).toContainText("Morning brief: done");
});

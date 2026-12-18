// A person's first week: three lines to try over the folded talk line (ADR 0811).
import { expect, test } from "@playwright/test";
import { DESK, openShell, step } from "./shell-helpers";

test.use({ viewport: DESK, timezoneId: "UTC" });

test("a new desk offers three lines to try; a press sends one and the close button ends it", async ({
  page,
}, info) => {
  await openShell(page, "?lang=ko");
  const row = page.locator(".talk-over > .talk-try");
  await expect(row).toBeVisible();
  await expect(row.locator(".talk-try-chip")).toHaveText([
    "“뭐 할 수 있어?”",
    "“스크린샷 찍어”",
    "“소리 줄여”",
  ]);
  // It stands over the folded line, centred on it.
  const pill = await page.locator(".talk-pill").boundingBox();
  const over = await row.boundingBox();
  expect(over && pill && over.y + over.height <= pill.y).toBe(true);
  expect(
    over && pill && Math.abs(over.x + over.width / 2 - (pill.x + pill.width / 2)),
  ).toBeLessThan(2);
  await page.screenshot({ path: info.outputPath("talk-try-dark.png") });

  // A press sends the line as typed: Eris says what she can do here, and the line leaves the row.
  await row.locator('[data-try="abilities"]').click();
  await expect(row.locator(".talk-try-chip")).toHaveCount(2);
  await step(page, 400);

  // Opening the line hides the row; folding it shows the row again.
  await page.locator(".talk-launch").click();
  await expect(row).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(row).toBeVisible();

  await row.locator(".talk-try-close").click();
  await expect(row).toBeHidden();
});

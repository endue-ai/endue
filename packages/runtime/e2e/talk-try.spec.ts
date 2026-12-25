// A person's first week: three lines to try over the folded talk line (ADR 0811).
import { expect, type Locator, test } from "@playwright/test";
import { DESK, openShell, step } from "./shell-helpers";

test.use({ viewport: DESK, timezoneId: "UTC" });

/** The parts of the row that what lies under it shows through. */
const bare = (row: Locator) =>
  row.evaluate((el) =>
    [...el.children]
      .filter((part) => {
        const [, , , alpha = 1] = (
          getComputedStyle(part).backgroundColor.match(/[\d.]+/g) ?? []
        ).map(Number);
        return alpha < 1;
      })
      .map((part) => part.className),
  );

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

  // The label, the lines and the close button each have a surface: whatever window lies under the
  // row, its words do not run into theirs.
  expect(await bare(row)).toEqual([]);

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

test("in the app's smallest window the longest lines stand in one row over the folded line, none on another", async ({
  page,
}, info) => {
  // French says them longest; the app's window is never smaller (`with_min_inner_size`).
  await page.setViewportSize({ width: 1024, height: 500 });
  await openShell(page, "?lang=fr");
  const row = page.locator(".talk-over > .talk-try");
  await expect(row).toBeVisible();
  await page.screenshot({ path: info.outputPath("talk-try-smallest.png") });
  const parts = await row.evaluate((el) =>
    [...el.children].map((part) => {
      const { left, top, right, bottom } = part.getBoundingClientRect();
      return { left, top, right, bottom, cut: part.scrollWidth > part.clientWidth };
    }),
  );
  expect(parts).toHaveLength(5);
  const pill = await page.locator(".talk-pill").boundingBox();
  let end = 0;
  for (const part of parts) {
    expect(part).toMatchObject({ top: parts[0]?.top, cut: false });
    expect(part.left).toBeGreaterThanOrEqual(end);
    expect(part.bottom).toBeLessThanOrEqual(pill?.y ?? 0);
    end = part.right;
  }
  expect(end).toBeLessThanOrEqual(1024);
});

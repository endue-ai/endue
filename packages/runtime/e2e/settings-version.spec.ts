import { expect, type Page, test } from "@playwright/test";
import { openShell } from "./shell-helpers";

// Settings › General says which endue runs and what its updater is doing, under endue's own name.

const group = (page: Page) => page.locator(".desk-settings .settings-version");

async function openGeneral(page: Page, query: string): Promise<void> {
  await openShell(page, query);
  await page.evaluate(() =>
    window.__shell.desk.runtime.commands.run("desk.settings.open", { section: "general" }),
  );
  await expect(page.locator(".desk-settings")).toBeVisible();
}

for (const [lang, version, updates] of [
  ["en", "Version 0.8.1", /^Up to date · Stable channel · Checked /u],
  ["ko", "버전 0.8.1", /^최신 버전입니다 · 안정 채널 · /u],
] as const)
  test(`General shows the running version and its updates in ${lang}`, async ({ page }, info) => {
    await openGeneral(page, `?lang=${lang}&version=0.8.1`);
    await expect(group(page).locator("[data-version]")).toHaveText(version);
    await expect(group(page).locator("[data-version-updates]")).toHaveText(updates);
    await expect(group(page).locator("[data-version-commit]")).toContainText("3988d43");
    // Seen at once, with nothing scrolled.
    await expect(group(page)).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath(`version-${lang}.png`) });

    // The updater's news while the window is open.
    await page.evaluate(() =>
      window.__shell.stub.emit({
        event: "update.changed",
        data: {
          state: "staged",
          staged: true,
          current: { version: "0.8.1" },
          release: { version: "0.9.0" },
          channel: "stable",
        },
      }),
    );
    await expect(group(page).locator("[data-version-updates]")).toContainText("endue 0.9.0");
    await expect(group(page).locator("[data-version-commit]")).toBeHidden();
    await page.screenshot({ path: info.outputPath(`version-${lang}-ready.png`) });
  });

test("the longest version wraps inside its row on a narrow window", async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 720 });
  const version = `1.0.0-${"a".repeat(58)}`;
  await openGeneral(page, `?lang=en&version=${version}`);
  await expect(group(page).locator("[data-version]")).toHaveText(`Version ${version}`);
  const over = await group(page).evaluate((el) =>
    [el, ...el.querySelectorAll<HTMLElement>("*")].some(
      (n) => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).display !== "inline",
    ),
  );
  expect(over).toBe(false);
  await page.screenshot({ path: info.outputPath("version-narrow.png") });
});

test("a host that knows no version shows no empty group", async ({ page }) => {
  await openGeneral(page, "?lang=en");
  await expect(page.locator('.desk-settings [data-key="dnd"]')).toBeVisible();
  await expect(group(page)).toBeHidden();
});

import { expect, test } from "@playwright/test";
import { DESK, openShell } from "./shell-helpers";

test.use({ viewport: DESK });

test("create a space from the sidebar and open its Front Desk", async ({ page }) => {
  await openShell(page, "?lang=en&endue=signed-in");
  await page.getByRole("button", { name: "Create a new space" }).click();
  const form = page.locator("[data-new-space]");
  await form.getByRole("textbox", { name: "Space name" }).fill("Release planning");
  await form.getByLabel("Scout", { exact: true }).check();
  await form.getByRole("button", { name: "Create space", exact: true }).click();
  const card = page.locator("[data-endue-space-view]").filter({ hasText: "Release planning" });
  await expect(card.locator('[data-face="front"] .endue-title')).toHaveText("Release planning");
  await expect(card.locator('[data-face="front"] .endue-handle')).toContainText("Miso");
  await expect(
    page
      .locator(".sidebar [data-endue-space]")
      .filter({ hasText: "Release planning" })
      .or(page.locator('.sidebar [aria-label*="Release planning"]'))
      .first(),
  ).toBeAttached();
});

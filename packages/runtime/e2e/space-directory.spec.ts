import { expect, test } from "@playwright/test";
import { DESK, openShell } from "./shell-helpers";

test.use({ viewport: DESK });
test("browse, edit, archive and restore a space from the sidebar", async ({ page }) => {
  await openShell(page, "?lang=en&endue=signed-in");
  await page.getByRole("button", { name: "Browse spaces" }).click();
  const dir = page.locator("[data-space-directory]");
  await dir.getByRole("textbox", { name: "Search spaces" }).fill("Reading club");
  await dir.getByRole("button", { name: "Manage" }).click();
  await dir.getByLabel("Space name").fill("Reading group");
  await dir.getByRole("button", { name: "Save" }).click();
  await dir.getByRole("textbox", { name: "Search spaces" }).fill("Reading group");
  await dir.getByRole("button", { name: "Manage" }).click();
  await dir.getByRole("button", { name: "Archive", exact: true }).click();
  await dir.getByRole("button", { name: "Confirm archive" }).click();
  await expect(dir.getByRole("button", { name: "Reading group" })).toHaveCount(0);
  await dir.getByLabel("Filter").selectOption("archived");
  await dir.getByRole("button", { name: "Manage" }).click();
  await dir.getByRole("button", { name: "Restore", exact: true }).click();
  await dir.getByLabel("Filter").selectOption("all");
  await dir.getByRole("button", { name: "Reading group" }).click();
  await expect(page.locator('[data-endue-space-view] .endue-title').first()).toHaveText("Reading group");
});

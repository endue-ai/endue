import { expect, test } from "@playwright/test";
import { openShell } from "./shell-helpers";

test("a member creates a project, starts a ticket and closes it in the native space", async ({
  page,
}) => {
  await openShell(page, "?lang=en&endue=signed-in");
  await page.locator('.sidebar [data-endue-space="sp_sample001"]').click();
  const space = page.locator("[data-space-workspace]");
  await space.getByRole("button", { name: "Projects", exact: true }).click();
  const panel = space.locator("[data-space-projects]");
  await panel.getByRole("button", { name: "New project", exact: true }).click();
  await panel.getByLabel("Project name", { exact: true }).fill("Release planning");
  await panel.getByLabel("Project code", { exact: true }).fill("REL");
  await panel.getByRole("button", { name: "Create project", exact: true }).click();
  await expect(panel.getByRole("heading", { name: "Release planning" })).toBeVisible();
  await panel.getByRole("button", { name: "New ticket", exact: true }).click();
  await panel.getByLabel("Ticket title", { exact: true }).fill("Prepare the release");
  await panel.getByRole("button", { name: "Create ticket", exact: true }).click();
  await expect(panel.getByRole("heading", { name: "Prepare the release" })).toBeVisible();
  await panel.getByRole("button", { name: "Start ticket", exact: true }).click();
  await expect(panel.getByText("In progress", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Close ticket", exact: true }).click();
  await panel.getByRole("button", { name: "Confirm close", exact: true }).click();
  await expect(panel.getByText("Done", { exact: true })).toBeVisible();
});

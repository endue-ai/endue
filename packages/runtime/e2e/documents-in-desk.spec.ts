import { expect, test } from "@playwright/test";
import { openShell } from "./shell-helpers";

test("opens documents from a space and saves, restores and removes a document", async ({
  page,
}) => {
  await openShell(page, "?lang=en&endue=signed-in");
  await page.locator('.sidebar [data-endue-space="sp_sample001"]').click();
  const surface = page.locator('[data-space-workspace="sp_sample001"]');
  await surface.getByRole("button", { name: "Documents", exact: true }).click();
  const docs = surface.locator("[data-space-documents]");
  await docs.getByRole("button", { name: "New document" }).click();
  await docs.getByRole("textbox", { name: "Title", exact: true }).fill("Deployment notes");
  await docs.getByRole("textbox", { name: "Content" }).fill("Reviewed draft");
  await docs.locator('[name="visibility"]').selectOption("private");
  await docs.locator('[name="member"]').selectOption({ label: "Space teammate" });
  await docs.locator('[data-action="add-person"]').click();
  await expect(docs.locator('[data-person="usr_teammate"]')).toContainText("Space teammate");
  await docs.getByRole("button", { name: "Create", exact: true }).click();
  await expect(docs.getByRole("heading", { name: "Deployment notes" })).toBeVisible();
  await docs.getByRole("button", { name: "Edit", exact: true }).click();
  await docs.getByRole("textbox", { name: "Content" }).fill("Published draft");
  await docs.getByRole("button", { name: "Save", exact: true }).click();
  await expect(docs.getByText("Published draft", { exact: true })).toBeVisible();
  await docs.getByRole("button", { name: "Version history" }).click();
  await docs.getByRole("button", { name: /Version 1 ·/ }).click();
  await expect(docs.getByText("Reviewed draft", { exact: true })).toBeVisible();
  await docs.getByRole("button", { name: "Restore this version" }).click();
  await docs.locator('[data-action="confirm"]').click();
  await expect(docs.getByText("Reviewed draft", { exact: true })).toBeVisible();
  await docs.getByRole("button", { name: "Delete permanently" }).click();
  await docs.locator('[data-action="confirm"]').click();
  await expect(docs.getByRole("heading", { name: "Documents" })).toBeVisible();
  await expect(docs.getByRole("button", { name: "Deployment notes" })).toHaveCount(0);
});

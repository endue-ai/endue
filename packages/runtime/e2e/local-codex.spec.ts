import { expect, test } from "@playwright/test";
import { DESK, openShell } from "./shell-helpers";

test.use({ viewport: DESK });

test("Codex projects reveal their actions immediately and open chats", async ({ page }) => {
  await openShell(page, "?lang=en&localAgents=1");
  await page.locator('[data-local-agent="codex"]').click();
  const codex = page.locator('[data-local-view="codex"]');
  const project = codex.locator('.local-project[data-project="/Users/you/work/lumen"]');
  const toggle = project.getByRole("button", { name: "lumen", exact: true });
  const newChat = project.getByRole("button", { name: "New chat in lumen" });

  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveCSS("transition-duration", "0s");
  await toggle.hover();
  await expect(newChat).toHaveCSS("opacity", "1");
  await toggle.click();
  await project.getByRole("button", { name: "Speed up the image resizer" }).click();
  await expect(codex.locator(".local-detail-title")).toHaveText("Speed up the image resizer");

  await newChat.click();
  await expect(codex.getByRole("textbox", { name: "Folder" })).toHaveValue("/Users/you/work/lumen");
});

test("Codex exposes configured models, pins, project files, archives and notifications", async ({
  page,
}) => {
  await openShell(page, "?lang=en&localAgents=1");
  await page.locator('[data-local-agent="codex"]').click();
  const codex = page.locator('[data-local-view="codex"]');
  const recent = codex
    .locator(".local-session-wrap")
    .filter({ hasText: "Rename the config loader" })
    .last();
  await recent.hover();
  await recent.getByRole("button", { name: "Pin chat", exact: true }).click();
  await expect(codex.locator(".local-sidebar-label").first()).toHaveText("Priority");

  await recent.getByRole("button", { name: "Rename the config loader" }).click();
  await codex.getByRole("button", { name: "Project files" }).click();
  const files = codex.locator(".local-file-panel");
  await expect(files.getByRole("button", { name: "README.md" })).toBeVisible();
  await files.getByRole("button", { name: "src" }).click();
  await expect(files.getByRole("button", { name: "main.ts" })).toBeVisible();
  await files.getByRole("searchbox", { name: "Filter files…" }).fill("main.ts");
  await expect(files.getByRole("button", { name: "src/main.ts" })).toBeVisible();
  await expect(files.getByRole("button", { name: "README.md" })).toHaveCount(0);
  await files.getByRole("button", { name: "Close" }).click();

  await codex.locator(".local-model-label").click();
  await codex.getByRole("combobox", { name: "Model", exact: true }).selectOption("fixture-codex");
  await codex.getByRole("combobox", { name: "Reasoning effort" }).selectOption("high");
  await expect(codex.locator(".local-model-label")).toHaveText("Fixture CodexHigh");
  await codex.locator(".local-model-label").click();

  await codex.locator(".local-prompt").fill("Review the fixtures");
  await codex.getByRole("button", { name: "Hand over" }).click();
  const inbox = codex.getByRole("button", { name: "1 unread notifications" });
  await expect(inbox).toBeVisible();
  await inbox.click();
  await expect(codex.locator(".local-inbox")).toContainText("Review the fixtures");
  await codex.getByRole("button", { name: "Mark all read" }).click();
  await codex.getByRole("button", { name: "Notifications", exact: true }).click();

  await codex.getByRole("button", { name: "Archive chat", exact: true }).click();
  await expect(codex.getByRole("button", { name: "Restore chat", exact: true })).toBeVisible();
  const archivedTitle = codex.locator(".local-session-title").getByText("Rename the config loader");
  await expect(archivedTitle).toHaveCount(0);
  await codex.getByRole("tab", { name: "Archive", exact: true }).click();
  await expect(archivedTitle.first()).toBeVisible();
  await codex.getByRole("button", { name: "Restore chat", exact: true }).click();
  await expect(archivedTitle).toHaveCount(0);
});

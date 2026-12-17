import { expect, test } from "@playwright/test";
import { DESK, openAgentWindow, openShell } from "./shell-helpers";

test.use({ viewport: DESK });

test("Codex projects reveal their actions immediately and open chats", async ({ page }) => {
  await openShell(page, "?lang=en&localAgents=1");
  await openAgentWindow(page, '[data-local-agent="codex"]');
  const codex = page.locator('[data-local-view="codex"]');
  const project = codex;
  const toggle = project.getByRole("button", { name: "lumen", exact: true });
  const newChat = project.getByRole("button", { name: "New chat in lumen" });

  await expect(toggle).toBeVisible();
  await toggle.hover();
  await expect(newChat).toBeVisible();

  await project.locator(".session").filter({ hasText: "Speed up the image resizer" }).click();
  await expect(codex.locator(".reader-head h2")).toHaveText("Speed up the image resizer");

  const back = codex.locator(".nav-toggle");
  if (await back.isVisible()) await back.click();
  await newChat.click();
  await expect(codex.getByRole("textbox", { name: "Folder" })).toHaveValue("/Users/you/work/lumen");
});

test("Codex exposes configured models, pins, project files, archives and notifications", async ({
  page,
}) => {
  await openShell(page, "?lang=en&localAgents=1");
  await openAgentWindow(page, '[data-local-agent="codex"]');
  const codex = page.locator('[data-local-view="codex"]');
  const recent = codex.locator(".session").filter({ hasText: "Rename the config loader" });
  await recent.click();
  await codex.getByRole("button", { name: "Pin chat", exact: true }).click();
  await expect(codex.locator(".local-pins")).toContainText("Rename the config loader");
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
  const archivedTitle = recent;
  const back = codex.locator(".nav-toggle");
  if (await back.isVisible()) await back.click();
  await expect(archivedTitle).toHaveCount(0);
  await codex.getByRole("tab", { name: /^Archive/ }).click();
  await expect(archivedTitle.first()).toBeVisible();
  await recent.click();
  await codex.getByRole("button", { name: "Restore chat", exact: true }).click();
  await expect(archivedTitle).toHaveCount(0);
});

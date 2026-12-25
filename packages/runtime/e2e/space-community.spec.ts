import { expect, test } from "@playwright/test";
import { openShell } from "./shell-helpers";

test("a space member posts in the lobby and manages a note on the wall", async ({ page }) => {
  await openShell(page, "?lang=en&endue=signed-in");
  await page.locator('.sidebar [data-endue-space="sp_sample001"]').click();
  const workspace = page.locator("[data-space-workspace]");
  await workspace.getByRole("button", { name: "Lobby", exact: true }).click();
  await workspace.getByLabel("Message", { exact: true }).fill("Can we start here?");
  await workspace.getByRole("button", { name: "Send message" }).click();
  await expect(workspace.getByText("Can we start here?", { exact: true })).toBeVisible();
  await workspace.locator('[data-action="overview"]').click();
  await workspace.getByRole("button", { name: "Wall", exact: true }).click();
  await workspace.getByLabel("Note", { exact: true }).fill("Office hours moved");
  await workspace.getByRole("button", { name: "Post note" }).click();
  const note = workspace.getByRole("article").filter({ hasText: "Office hours moved" });
  await note.getByRole("button", { name: "Hide note" }).click();
  await expect(note.getByText("Hidden", { exact: true })).toBeVisible();
  await note.getByRole("button", { name: "Show note" }).click();
  await note.getByRole("button", { name: "Delete note" }).click();
  await workspace.getByRole("button", { name: "Confirm deletion" }).click();
  await expect(note).toHaveCount(0);
});

test("the Korean space panels fit a narrow window with either colour scheme", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const init = encodeURIComponent(
    JSON.stringify({ "desk.theme.contrast": "high", "desk.theme.motion": "reduce" }),
  );
  await openShell(page, `?lang=ko&endue=signed-in&init=${init}`);
  await page.locator('.sidebar [data-endue-space="sp_sample001"]').click();
  const workspace = page.locator("[data-space-workspace]");
  const id = await workspace.evaluate((el) =>
    el.closest("section.surface")?.getAttribute("data-surface"),
  );
  if (!id) throw Error("Space window missing");
  await page.evaluate((id) => window.__shell.wm.place(id, { x: 200, y: 100, w: 360, h: 420 }), id);
  for (const scheme of ["dark", "light"]) {
    await page.evaluate((s) => window.__shell.desk.runtime.commands.run(`desk.theme.${s}`), scheme);
    for (const name of ["로비", "담벼락", "문서", "프로젝트"]) {
      await workspace.getByRole("button", { name, exact: true }).click();
      const panel = workspace.locator(
        "[data-space-community],[data-space-documents],[data-space-projects]",
      );
      await expect(panel.getByRole("heading", { name, exact: true })).toBeVisible();
      expect(
        await panel.evaluate(
          (el) => el.clientWidth > 0 && el.clientWidth <= 360 && el.scrollWidth <= el.clientWidth,
        ),
      ).toBe(true);
      await workspace.locator('[data-action="overview"]').click();
    }
  }
});

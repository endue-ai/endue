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
  await expect(page.getByRole("button", { name: "Release planning space" })).toBeVisible();
});

test("the Korean form fits a narrow window in both schemes", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const settings = encodeURIComponent(
    JSON.stringify({ "desk.theme.contrast": "high", "desk.theme.motion": "reduce" }),
  );
  await openShell(page, `?lang=ko&endue=signed-in&init=${settings}`);
  await page.getByRole("button", { name: "새 스페이스 만들기" }).click();
  const form = page.locator("[data-new-space]");
  const windowId = await form.evaluate((el) =>
    el.closest("section.surface")?.getAttribute("data-surface"),
  );
  if (!windowId) throw new Error("No New space window");
  await page.evaluate(
    (id) => window.__shell.wm.place(id, { x: 600, y: 200, w: 360, h: 500 }),
    windowId,
  );
  for (const scheme of ["dark", "light"]) {
    await page.evaluate((s) => window.__shell.desk.runtime.commands.run(`desk.theme.${s}`), scheme);
    await expect(form.getByLabel("스페이스 이름")).toBeVisible();
    expect(
      await form.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientWidth <= 360),
    ).toBe(true);
  }
});

import { expect, test } from "@playwright/test";
import { DESK, openShell } from "./shell-helpers";

test.use({ viewport: DESK });
test("browse, edit, archive and restore a space from the sidebar", async ({ page }) => {
  await openShell(page, "?lang=en&endue=signed-in");
  await page.getByRole("button", { name: "Browse spaces" }).click();
  const dir = page.locator("[data-space-directory]");
  await dir.getByRole("searchbox", { name: "Search spaces" }).fill("Reading club");
  await dir.getByRole("button", { name: "Manage" }).click();
  await dir.getByLabel("Space name").fill("Reading group");
  await dir.getByRole("button", { name: "Save" }).click();
  await dir.getByRole("searchbox", { name: "Search spaces" }).fill("Reading group");
  await dir.getByRole("button", { name: "Manage" }).click();
  await dir.getByRole("button", { name: "Archive", exact: true }).click();
  await dir.getByRole("button", { name: "Confirm archive" }).click();
  await expect(dir.getByRole("button", { name: "Reading group" })).toHaveCount(0);
  await dir.getByLabel("Filter").selectOption("archived");
  await dir.getByRole("button", { name: "Manage" }).click();
  await dir.getByRole("button", { name: "Restore", exact: true }).click();
  await dir.getByLabel("Filter").selectOption("all");
  await dir.getByRole("button", { name: "Reading group" }).click();
  await expect(page.locator("[data-endue-space-view] .endue-title").first()).toHaveText(
    "Reading group",
  );
});

test("the Korean directory remains usable in a narrow window across appearance settings", async ({
  page,
}) => {
  const init = encodeURIComponent(
    JSON.stringify({ "desk.theme.contrast": "high", "desk.theme.motion": "reduce" }),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openShell(page, `?lang=ko&endue=signed-in&init=${init}`);
  await page.getByRole("button", { name: "스페이스 둘러보기" }).click();
  const dir = page.locator("[data-space-directory]");
  const id = await dir.evaluate((el) =>
    el.closest("section.surface")?.getAttribute("data-surface"),
  );
  if (!id) throw new Error("Missing directory window");
  await page.evaluate((id) => window.__shell.wm.place(id, { x: 600, y: 200, w: 360, h: 500 }), id);
  for (const scheme of ["dark", "light"]) {
    await page.evaluate((s) => window.__shell.desk.runtime.commands.run(`desk.theme.${s}`), scheme);
    await expect(dir.getByRole("searchbox", { name: "스페이스 검색" })).toBeVisible();
    expect(
      await dir.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientWidth <= 360),
    ).toBe(true);
  }
});

import { expect, test } from "@playwright/test";
import { openShell } from "./shell-helpers";

for (const lang of ["ko", "en"]) {
  test(`native work, attention and result versions in ${lang}`, async ({ page }) => {
    await openShell(page, `?lang=${lang}&endue=signed-in`);
    await page.locator('.sidebar [data-endue-space="sp_sample001"]').click();
    const workspace = page.locator("[data-space-workspace]");
    await workspace
      .getByRole("button", { name: lang === "ko" ? "업무" : "Work", exact: true })
      .click();
    const panel = workspace.locator("[data-space-work]");
    const click = (key: string) => panel.locator(`button[data-work="${key}"]`).first().click();
    await click("new");
    await panel.locator("textarea[name=goal]").fill("Prepare the release");
    await click("create");
    await expect(panel.getByRole("heading", { name: "Prepare the release" })).toBeVisible();
    await click("attention");
    await panel.locator("input[name=answer]").fill("Approved");
    await click("resolve");
    await expect(panel.locator("[data-work=resolve]")).toHaveCount(0);
    await click("results");
    await click("result");
    await panel.locator("input[name=artifact]").fill("art_release");
    await click("version");
    await expect(panel.locator("[data-latest]")).toContainText("2");
    await panel.locator("select[name=version]").selectOption({ index: 0 });
    await click("accept");
    await expect(panel.locator("[data-accepted]")).toContainText("1");
    await expect(panel.locator("[data-latest]")).toContainText("2");
    await click("clear");
    await expect(panel.locator("[data-accepted]")).not.toContainText("1");
    await expect(panel.locator("iframe")).toHaveCount(0);
  });
}

test("work forms fit a narrow native window in both schemes and reduced motion", async ({
  page,
}) => {
  const init = encodeURIComponent(
    JSON.stringify({ "desk.theme.contrast": "high", "desk.theme.motion": "reduce" }),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openShell(page, `?lang=ko&endue=signed-in&init=${init}`);
  await page.locator('.sidebar [data-endue-space="sp_sample001"]').click();
  const workspace = page.locator("[data-space-workspace]");
  await workspace.locator('button[data-action="work"]').click();
  const panel = workspace.locator("[data-space-work]");
  const id = await panel.evaluate((el) =>
    el.closest("section.surface")?.getAttribute("data-surface"),
  );
  if (!id) throw new Error("Missing space window");
  await page.evaluate((id) => window.__shell.wm.place(id, { x: 300, y: 150, w: 360, h: 500 }), id);
  await panel.locator('button[data-work="new"]').click();
  for (const scheme of ["light", "dark"]) {
    await page.evaluate((s) => window.__shell.desk.runtime.commands.run(`desk.theme.${s}`), scheme);
    await expect(panel.locator("textarea[name=goal]")).toBeVisible();
    expect(
      await panel.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientWidth <= 360),
    ).toBe(true);
  }
});

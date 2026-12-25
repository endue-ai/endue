// Work in a folder at the talk line (ADR 0892): the chip that goes with the line, the panel it opens
// in the tray, and the ways to leave it, by pointer and by keyboard.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell } from "./shell-helpers";

test.use({ viewport: DESK });

/** Where the PR's frames go, when asked: `WORK_SHOTS=<dir>`, each in the dark scheme and the light. */
const SHOTS = process.env.WORK_SHOTS;
async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  for (const scheme of ["light", "dark"]) {
    await page.evaluate(
      (s) => window.__shell.desk.runtime.settings.set("desk.theme.scheme", s),
      scheme,
    );
    await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
    await page.screenshot({ path: join(SHOTS, `${name}-${scheme}.png`) });
  }
}

const chip = (page: Page) => page.locator(".work-chip");
const panel = (page: Page) => page.locator(".work-panel");
const input = (page: Page) => page.locator("#composer-input");
const run = (page: Page, id: string) =>
  page.evaluate((command) => window.__shell.desk.runtime.commands.run(command), id);
const given = (page: Page) => page.evaluate(() => window.__shell.work?.given);

test("a recent folder is chosen from the chip, and the person writes on", async ({ page }) => {
  await openShell(page, "?lang=en&work=1");
  await expect(chip(page)).toBeHidden();
  await page.keyboard.press("Enter");
  await expect(chip(page)).toHaveText("Work in a folder");
  await chip(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(chip(page)).toHaveAttribute("aria-expanded", "true");
  await shot(page, "none");
  await panel(page).getByRole("button", { name: /^desk/ }).click();
  await expect(panel(page)).toBeHidden();
  await expect(input(page)).toBeFocused();
  await expect(chip(page)).toHaveText("deskmain · Read and change");
  expect(await given(page)).toEqual([{ path: "~/code/desk", access: "edit" }]);
  await shot(page, "chosen");
});

test("the panel shows the folder, and changes what she may do there", async ({ page }) => {
  await openShell(page, "?lang=en&work=folder");
  await page.keyboard.press("Enter");
  await chip(page).click();
  await expect(panel(page).locator(".work-folder strong")).toHaveText("desk");
  await shot(page, "folder");
  await panel(page).getByRole("radio", { name: "Read only" }).click();
  await expect(panel(page).getByRole("radio", { name: "Read only" })).toBeFocused();
  await expect(chip(page)).toContainText("Read only");
  await panel(page).getByRole("checkbox").check();
  expect(await given(page)).toEqual([
    { path: "~/code/desk", access: "read" },
    { path: "~/code/desk", access: "read", keep: true },
  ]);
  await panel(page).getByRole("button", { name: "Stop working here" }).click();
  await expect(chip(page)).toHaveText("Work in a folder");
  await expect(panel(page)).toBeVisible();
});

test("it opens by its command and goes by Escape, by writing and by a press outside", async ({
  page,
}) => {
  await openShell(page, "?lang=en&work=1");
  await run(page, "desk.eris.folder");
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).locator("button").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await expect(input(page)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(chip(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toBeVisible();
  await input(page).focus();
  await page.keyboard.type("fix");
  await expect(panel(page)).toBeHidden();
  await input(page).fill("");
  await chip(page).click();
  await expect(panel(page)).toBeVisible();
  await page.mouse.click(700, 120);
  await expect(panel(page)).toBeHidden();
  await expect(page.locator(".talk-pill")).not.toHaveAttribute("data-state", "edit");
});

test("a folder too wide is refused in words, and none is taken when the window is closed", async ({
  page,
}) => {
  await openShell(page, "?lang=en&work=open");
  await run(page, "desk.eris.folder");
  await page.evaluate(() => {
    if (window.__shell.work) window.__shell.work.picked = "~";
  });
  await panel(page).getByRole("button", { name: "Choose a folder…" }).click();
  await expect(panel(page).getByRole("alert")).toHaveText(
    "That folder is too wide to work in. Choose the folder of one project.",
  );
  await expect(panel(page)).toContainText("This computer cannot keep a command inside the folder");
  await shot(page, "refused");
  await page.evaluate(() => {
    if (window.__shell.work) window.__shell.work.picked = null;
  });
  await panel(page).getByRole("button", { name: "Choose a folder…" }).click();
  await expect(panel(page)).toBeVisible();
  expect(await given(page)).toEqual([{ path: "~", access: "edit" }]);
});

test.describe("on a small desk", () => {
  test.use({ viewport: { width: 360, height: 560 } });

  test("the panel stays on screen in Korean, and what does not fit scrolls into view", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openShell(page, "?lang=ko&work=folder");
    await run(page, "desk.eris.folder");
    await expect(panel(page)).toBeVisible();
    const box = await panel(page).boundingBox();
    if (!box) throw new Error("the panel has no box");
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    expect(box.y + box.height).toBeLessThanOrEqual(560);
    // Nothing of it runs out sideways, whatever the language's words take.
    const [wide, room] = await panel(page).evaluate((el) => [el.scrollWidth, el.clientWidth]);
    expect(wide).toBeLessThanOrEqual(room ?? 0);
    await shot(page, "small");
    const rules = panel(page).getByRole("button", { name: "규칙과 한도" });
    await rules.scrollIntoViewIfNeeded();
    await expect(rules).toBeInViewport();
    await shot(page, "small-end");
  });

  test("forced colours keep an edge around the panel", async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active" });
    await openShell(page, "?lang=en&work=folder");
    await run(page, "desk.eris.folder");
    await expect(panel(page)).toBeVisible();
    const edge = await page
      .locator(".talk-tray")
      .evaluate((el) => getComputedStyle(el).borderTopStyle);
    expect(edge).toBe("solid");
  });
});

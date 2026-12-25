import { expect, type Locator, type Page, test } from "@playwright/test";
import { contrast, parseColor } from "../src/shell/contrast";
import { DESK, openApps, openShell } from "./shell-helpers";

// An app's mark (ADR 0944): the icon its manifest names on a tile in the colour of its kind of work,
// and its letters on the plain tile when it names none. The same app is the same mark in Settings ›
// Apps, in its window's title and in the notification centre, and its icon reads at 3:1 or better in
// light and dark. "Colour behind each icon" in Settings › Appearance puts every icon on the plain
// tile, and back. The pictures of each place are kept with the run.
test.use({ viewport: DESK });

const NOTES = "endue.notes";
const settings = (page: Page) => page.locator(".desk-settings");
const inSettings = (page: Page, id: string) =>
  settings(page).locator(`[data-app-row="${id}"] .desk-app-mark`);
const inTitle = (page: Page) =>
  page.locator(`section.surface[data-surface="${NOTES}"] .desk-app-mark`).first();
const notices = (page: Page) => page.getByRole("dialog", { name: "Notifications" });
const inNotice = (page: Page, title: string) =>
  notices(page).getByRole("listitem").filter({ hasText: title }).locator(".desk-app-mark");

const scheme = (page: Page, value: "light" | "dark") =>
  page.evaluate((v) => window.__shell.desk.runtime.settings.set("desk.theme.scheme", v), value);

/** The colours a mark is drawn in: its tile's, and its icon's or its letters'. */
const drawn = (mark: Locator) =>
  mark.evaluate((el) => {
    const { backgroundColor, color } = getComputedStyle(el);
    return { tile: backgroundColor, glyph: color };
  });
const reads = async (mark: Locator) => {
  const { tile, glyph } = await drawn(mark);
  return contrast(parseColor(glyph), parseColor(tile));
};

/** Notes' window and, over the desk, a notice of each kind: an app's, a failure's and the desk's. */
async function open(page: Page): Promise<void> {
  await openShell(page, "?installed=1&lang=en");
  await openApps(page, NOTES);
  await page.evaluate((notes) => {
    const { runtime } = window.__shell.desk;
    runtime.notify({ caller: notes, title: "Shared with Mira", level: "success" });
    runtime.notify({ caller: "market.clock", title: "The alarm did not ring", level: "error" });
    runtime.notify({ caller: "desk", title: "Synced", level: "info" });
  }, NOTES);
}

test("an app has one mark in Settings, its window's title and the notification centre", async ({
  page,
}, info) => {
  await open(page);
  for (const value of ["light", "dark"] as const) {
    await scheme(page, value);
    await expect(inTitle(page)).toHaveAttribute("data-hue", "amber");
    await page.keyboard.press("Meta+Shift+n");
    await expect(inNotice(page, "Shared with Mira")).toHaveAttribute("data-hue", "amber");
    // A failure stands at the mark's corner; an app with no icon goes by its letter, uncoloured.
    const failed = inNotice(page, "The alarm did not ring");
    await expect(failed.locator(".desk-app-badge.is-danger")).toHaveText("!");
    await expect(failed).toContainText("C");
    await expect(failed).not.toHaveAttribute("data-hue");
    await expect(inNotice(page, "Synced").locator('[data-icon="bell"]')).toBeVisible();
    await page.screenshot({ path: info.outputPath(`notices-${value}.png`) });
    const colours = await drawn(inNotice(page, "Shared with Mira"));
    expect(await drawn(inTitle(page))).toEqual(colours);
    for (const title of ["Shared with Mira", "The alarm did not ring", "Synced"])
      expect.soft(await reads(inNotice(page, title)), `${title}, ${value}`).toBeGreaterThan(3);
    await page.keyboard.press("Escape");

    await page.keyboard.press("Meta+Shift+x");
    await expect(inSettings(page, NOTES)).toHaveAttribute("data-hue", "amber");
    expect(await drawn(inSettings(page, NOTES))).toEqual(colours);
    await page.screenshot({ path: info.outputPath(`settings-apps-${value}.png`) });
    await page.keyboard.press("Escape");
    await expect(settings(page)).toBeHidden();
  }
});

test("with the colours off every app stands on the plain tile", async ({ page }, info) => {
  await open(page);
  const coloured = await drawn(inTitle(page));
  await page.evaluate(() => window.__shell.desk.runtime.commands.run("desk.settings.open"));
  await settings(page).locator('[data-key="settings-appearance"]').click();
  const row = settings(page).getByRole("switch", { name: "Colour behind each icon" });
  await expect(row).toBeChecked();
  await row.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("settings-on.png") });
  await row.click();
  await expect(row).not.toBeChecked();
  const tiles = settings(page).locator(".settings-app-marks .desk-app-mark");
  const plain = () => tiles.evaluateAll((all) => all.map((el) => getComputedStyle(el).background));
  await expect.poll(async () => new Set(await plain()).size).toBe(1);
  await page.screenshot({ path: info.outputPath("settings-off.png") });
  expect((await drawn(inTitle(page))).tile).not.toBe(coloured.tile);
  expect(await reads(inTitle(page))).toBeGreaterThan(3);
  await row.click();
  await expect.poll(() => drawn(inTitle(page))).toEqual(coloured);
});

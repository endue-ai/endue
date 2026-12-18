import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell, step } from "./shell-helpers";

// Names on the desk's edges for a new desk's first week (ADR 0817), on the real desk: a word
// stands under each button of the left bars and under Arrange, inside the bar's own width, and the
// agent bar keeps clear of the taller shortcut bar. Off, the icons stand alone again.
test.use({ viewport: DESK });

async function open(page: Page, names: "week" | "always" | "off", lang = "en") {
  const init = encodeURIComponent(
    JSON.stringify({ "desk.shell.names": names, "desk.shell.edges": "one" }),
  );
  await openShell(page, `?lang=${lang}&init=${init}`);
  await step(page, 100);
}

const box = async (page: Page, selector: string) => {
  const found = await page.locator(selector).first().boundingBox();
  if (!found) throw new Error(`${selector} has no box`);
  return found;
};

test("a word under each button, in the bar's width, and the bars keep clear", async ({ page }) => {
  await open(page, "always");
  await expect(page.locator(".shell")).toHaveAttribute("data-names", "on");
  for (const bar of [".shortcuts", ".sidebar", ".account-bar"]) {
    // Fleet's group steps aside with each thing in one place (ADR 0816), its word with it.
    const words = page.locator(`${bar} .bar-name:visible`);
    expect(await words.count(), bar).toBeGreaterThan(0);
    await expect(words.first(), bar).toBeVisible();
    const outer = await box(page, bar);
    for (const word of await words.all()) {
      const inner = await word.boundingBox();
      if (!inner) continue;
      expect(inner.x, bar).toBeGreaterThanOrEqual(outer.x);
      expect(inner.x + inner.width, bar).toBeLessThanOrEqual(outer.x + outer.width + 0.5);
    }
  }
  // Each word stands under its own button, not on it.
  const search = await box(page, ".shortcuts [data-key='shortcut-command:desk.palette.open']");
  const word = await box(page, ".shortcuts .bar-name");
  expect(word.y).toBeGreaterThanOrEqual(search.y + search.height - 2.5);
  // The rail's Arrange has its word too.
  await expect(page.locator(".rail [data-rail='arrange'] + .bar-name")).toHaveText("Arrange");
  // The agent bar starts under the shortcut bar, its words included.
  const shortcuts = await box(page, ".shortcuts");
  const agents = await box(page, ".sidebar");
  expect(agents.y).toBeGreaterThan(shortcuts.y + shortcuts.height);
  // The launcher at the bottom left steps aside with its word (ADR 0816).
  await expect(page.locator(".account-bar .launcher-button + .bar-name")).toBeHidden();
});

test("off, the icons stand alone", async ({ page }) => {
  await open(page, "off");
  await expect(page.locator(".shell")).toHaveAttribute("data-names", "off");
  await expect(page.locator(".bar-name").first()).toBeHidden();
});

test("a new desk begins its week with the names on", async ({ page }) => {
  await open(page, "week");
  await expect(page.locator(".shell")).toHaveAttribute("data-names", "on");
  await expect(page.locator(".shortcuts .bar-name").first()).toBeVisible();
});

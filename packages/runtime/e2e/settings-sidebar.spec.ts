import { expect, type Page, test } from "@playwright/test";
import { contrast, over, parseColor, type RGBA } from "../src/shell/contrast";
import { openShell, wear } from "./shell-helpers";

// The sidebar of Settings in the shell, whose own sheet colours buttons too (shell.css): the desk
// fixture without it never showed the selected row's words in the row's own fill (#993).

const dialog = (page: Page) => page.locator(".desk-settings");
const identity = (page: Page) => dialog(page).locator('[data-key="settings-identity"]');
const current = (page: Page) => dialog(page).locator('.settings-sidebar [aria-current="page"]');

async function openSettings(page: Page, section?: string): Promise<void> {
  await page.evaluate(
    (s) => window.__shell.desk.runtime.commands.run("desk.settings.open", s ? { section: s } : {}),
    section,
  );
  await expect(dialog(page)).toBeVisible();
}

/** The least contrast of the selected row's words and of its glyph with what is drawn under them. */
async function selected(page: Page): Promise<{ words: number; glyph: number }> {
  const samples = await current(page).evaluate((row) => {
    const layers: string[] = [];
    for (let el: Element | null = row; el; el = el.parentElement)
      layers.push(getComputedStyle(el).backgroundColor);
    const words = [...row.querySelectorAll("span, strong, small")]
      .filter((el) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE))
      // The letter of a missing picture is on its own disc.
      .filter((el) => !el.closest(".desk-avatar"))
      .map((el) => getComputedStyle(el).color);
    const glyphs = [...row.querySelectorAll(":scope > svg")].map(
      (el) => getComputedStyle(el).stroke,
    );
    return { layers, words, glyphs };
  });
  let under: RGBA = [0, 0, 0, 1];
  for (const layer of samples.layers.reverse()) under = over(parseColor(layer), under);
  const least = (colors: string[]) =>
    Math.min(...colors.map((color) => contrast(over(parseColor(color), under), under)));
  expect(samples.words.length).toBeGreaterThan(0);
  return { words: least(samples.words), glyph: least(samples.glyphs) };
}

for (const scheme of ["dark", "light"] as const)
  for (const level of ["normal", "high"] as const)
    test(`the selected row reads in ${scheme}, ${level} contrast`, async ({ page }, info) => {
      await openShell(page, "?lang=en&account=1");
      await page.evaluate(
        ([s, c]) => {
          const { settings } = window.__shell.desk.runtime;
          settings.set("desk.theme.scheme", s);
          settings.set("desk.theme.contrast", c);
        },
        [scheme, level] as const,
      );
      await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
      for (const section of ["general", "keyboard", "account"]) {
        await openSettings(page, section);
        await expect(current(page)).toHaveCount(1);
        const { words, glyph } = await selected(page);
        expect(words, `${section}'s words`).toBeGreaterThanOrEqual(4.5);
        if (section !== "account") expect(glyph, `${section}'s glyph`).toBeGreaterThanOrEqual(3);
        await page.screenshot({ path: info.outputPath(`settings-${section}.png`) });
      }
    });

test("the selected row reads however a design system marks it", async ({ page }) => {
  await openShell(page, "?lang=en&account=1");
  for (const selection of ["fill", "soft", "bar"] as const) {
    await wear(page, { row: { selection } });
    for (const section of ["general", "account"]) {
      await openSettings(page, section);
      expect((await selected(page)).words, `${selection}, ${section}`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test("the account is one entry: found by search, reached by the keyboard, marked when shown", async ({
  page,
}) => {
  await openShell(page, "?lang=en&account=1");
  await openSettings(page);
  const nav = dialog(page).getByRole("navigation", { name: "Settings" });
  const account = nav.getByRole("button", { name: /account|Ada Lovelace/ });
  await expect(account).toHaveCount(1);
  await expect(account).toHaveAttribute("data-key", "settings-identity");
  await expect(account).not.toHaveAttribute("aria-current", "page");

  // Tab from the search: the account first, then the sections, each once.
  await expect(dialog(page).getByRole("searchbox", { name: "Search settings" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(identity(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog(page).locator('[data-key="settings-general"]')).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(
    dialog(page).getByRole("heading", { name: "endue account", level: 1 }),
  ).toBeVisible();
  await expect(identity(page)).toHaveAttribute("aria-current", "page");
  await expect(identity(page)).toBeFocused();
  await expect(current(page)).toHaveCount(1);

  const search = dialog(page).getByRole("searchbox", { name: "Search settings" });
  await search.fill("time zone");
  await expect(nav.getByRole("button")).toHaveCount(1);
  await expect(identity(page)).toBeVisible();
  await search.fill("wallpaper");
  await expect(identity(page)).toBeHidden();
  await expect(current(page)).toHaveAttribute("data-key", "settings-appearance");
  await search.fill("");
  await expect(identity(page)).toBeVisible();
});

test("the one account entry fits a narrow window", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await openShell(page, "?lang=en&account=1");
  await openSettings(page, "account");
  await expect(identity(page)).toBeVisible();
  // Under 640px the sidebar is the kit's strip over the pane, which scrolls sideways (ADR 0943,
  // ADR 0945): the entry in it is whole, and the window itself never scrolls sideways.
  const whole = await identity(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  expect(whole).toBe(true);
  const strip = dialog(page).locator(".settings-sidebar");
  expect(await strip.evaluate((el) => getComputedStyle(el).overflowX)).toBe("auto");
  expect(await dialog(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

// ADR 0945: thirteen sections became seven and the account; an old section's id opens its place, at
// its tab, and a row that left General opens where it is now.
test("an old section's id opens its place, at its tab, and a moved row where it is", async ({
  page,
}) => {
  await openShell(page, "?lang=en&account=1");
  const heading = () => dialog(page).getByRole("heading", { level: 1 });
  const tab = (name: string) => dialog(page).getByRole("tab", { name, exact: true });
  const places: [string, string, string | undefined][] = [
    ["brain", "Eris", "Brain"],
    ["voice", "Eris", "Talk"],
    ["hands", "Input", "Hand gestures"],
    ["market", "Apps", "Market"],
    ["notifications", "General", undefined],
    ["accessibility", "Appearance", undefined],
    ["phone", "Connections", undefined],
  ];
  for (const [id, section, at] of places) {
    await openSettings(page, id);
    await expect(heading(), id).toHaveText(section);
    if (at) await expect(tab(at), id).toHaveAttribute("aria-selected", "true");
    else await expect(dialog(page).getByRole("tab"), id).toHaveCount(0);
  }
  // The tabs are a tab list: the arrows move between them.
  await openSettings(page, "voice");
  await tab("Talk").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab("Brain")).toBeFocused();
  await expect(tab("Brain")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(tab("Privacy")).toHaveAttribute("aria-selected", "true");
  // A folder's rules were General's: asked for there, they open on Eris's Work tab.
  await page.evaluate(() =>
    window.__shell.desk.runtime.commands.run("desk.settings.open", {
      section: "general",
      row: "desk.eris.work-rules",
    }),
  );
  await expect(heading()).toHaveText("Eris");
  await expect(tab("Work")).toHaveAttribute("aria-selected", "true");
  await expect(dialog(page).locator('[data-key="setting-desk.eris.work-rules"]')).toBeFocused();
});

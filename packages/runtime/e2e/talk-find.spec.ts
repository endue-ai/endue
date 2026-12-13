// The talk line is where the desk is searched (ADR 0732): its list finds the commands, the apps,
// the open windows and the settings as the person types. What holds the words whole stands over
// the line's own option, so the first row is what Enter does; the rest follows it. Mod+Enter on a
// window hands it to Eris with the next line. With nothing typed the list is what was run from
// here last, and none of it is chosen until an arrow moves to it.
import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell, step } from "./shell-helpers";

test.use({ viewport: DESK });

const input = (page: Page) => page.locator("#composer-input");
const rows = (page: Page) => page.getByRole("option");
const labels = (page: Page) => page.locator(".composer-option .composer-label");
const chosen = (page: Page) => page.locator(".composer-option.is-selected");

/** Type `text` in the open line, in place of what it held. */
async function type(page: Page, text: string) {
  await input(page).fill(text);
  await step(page, 240);
}

test("the list finds an app, a window, a command and a setting, the whole matches first", async ({
  page,
}) => {
  await openShell(page, "?lang=en");
  await page.keyboard.press("Alt+Space");
  await expect(input(page)).toBeFocused();
  // An installed app, by its name: Enter opens it, and its row says so.
  await type(page, "fleet");
  await expect(labels(page).first()).toHaveText("Fleet");
  await expect(rows(page).first().locator(".composer-detail")).toHaveText("App");
  await expect(chosen(page).locator(".composer-does")).toHaveText("↵Open");
  // A command and an open window of the same name stand over the line's own option.
  await type(page, "notes");
  const own = page.locator('.composer-option[data-choice="own"]');
  await expect(own.locator(".composer-label")).toHaveText("Tell Eris · notes");
  const all = await labels(page).allTextContents();
  const at = (label: string) => all.indexOf(label);
  expect(at("Open · Notes")).toBeGreaterThanOrEqual(0);
  expect(at("Notes")).toBeGreaterThanOrEqual(0);
  expect(at("Open · Notes")).toBeLessThan(at("Tell Eris · notes"));
  expect(at("Notes")).toBeLessThan(at("Tell Eris · notes"));
  // A setting is found too, after the line's own option: Enter never lands on it by itself.
  await type(page, "keyboard");
  await expect(
    page.locator('.composer-option[data-choice^="desk.settings.find:"]').first(),
  ).toBeVisible();
  const found = await page
    .locator(".composer-option")
    .evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.choice ?? ""));
  const firstSetting = found.findIndex((id) => id.startsWith("desk.settings.find:"));
  expect(found.indexOf("own")).toBeGreaterThanOrEqual(0);
  expect(firstSetting).toBeGreaterThan(found.indexOf("own"));
  // While the list shows, one tray holds it and the line.
  await expect(page.locator(".talk-pill")).toHaveAttribute("data-listed", "");
  // A line said to Eris that names nothing lists nothing.
  await type(page, "what should I do first today");
  await expect(rows(page)).toHaveCount(0);
});

test("Enter runs the first row, and Mod+Enter on a window hands it to Eris with the next line", async ({
  page,
}) => {
  await openShell(page, "?lang=en");
  await page.keyboard.press("Alt+Space");
  await type(page, "notes");
  // The window's row: Enter goes to it, Mod+Enter attaches it.
  const window_ = page.locator('.composer-option[data-choice="window:notes"]');
  await expect(window_).toBeVisible();
  while (!(await window_.evaluate((el) => el.classList.contains("is-selected"))))
    await page.keyboard.press("ArrowDown");
  await expect(chosen(page).locator(".composer-does")).toHaveText([
    /^↵/,
    "⌘↵Attach to the next line",
  ]);
  await page.keyboard.press("Meta+Enter");
  // It is a chip over the line now, and the line is open and empty for what to say.
  await expect(page.locator(".talk-with .talk-context-text")).toHaveText("Notes");
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveValue("");
  // Enter on the first row runs it: the calendar opens.
  await type(page, "calendar");
  await expect(chosen(page)).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(page.locator(".talk-pill")).not.toHaveAttribute("data-state", "edit");
});

test("the empty line lists what was run from here last, and chooses none until an arrow does", async ({
  page,
}) => {
  await openShell(page, "?lang=en");
  await page.keyboard.press("Alt+Space");
  // Nothing was run from here yet: the empty line lists nothing.
  await expect(rows(page)).toHaveCount(0);
  await type(page, "night");
  await expect(labels(page).first()).toHaveText("Profile · Night");
  await page.keyboard.press("Enter");
  await expect(page.locator(".mode-chip.is-current")).toHaveAttribute("data-mode", "night");
  // Opened again with nothing typed: what was run last, none chosen.
  await page.keyboard.press("Alt+Space");
  await expect(input(page)).toBeFocused();
  await expect(labels(page)).toHaveText(["Profile · Night"]);
  await expect(chosen(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(input(page)).toBeFocused();
  // An arrow chooses it, and Enter runs it.
  await page.evaluate(() =>
    window.__shell.desk.runtime.commands.run("desk.shell.mode-default").catch(() => undefined),
  );
  await page.keyboard.press("ArrowDown");
  await expect(chosen(page).locator(".composer-label")).toHaveText("Profile · Night");
});

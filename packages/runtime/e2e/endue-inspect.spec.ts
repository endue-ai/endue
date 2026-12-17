import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { DESK, openAgentWindow, openShell, step } from "./shell-helpers";

// An endue agent's Studio inspector in its window (ADR 0742): the board's Profile, Prompt, Model
// and Settings open a panel over the right of the Studio tab, where they change on endue AI as
// endue.ai's inspector changes them; in dark and light, and in a narrow window.
test.use({ viewport: DESK });

const MISO = "ag_sample0000000000000000001";
/** Where the PR's frames go, when asked: `INSPECT_SHOTS=<dir>`. */
const SHOTS = process.env.INSPECT_SHOTS;

async function shot(view: Locator, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const frame = view.locator("xpath=ancestor::section[contains(@class,'surface')]");
  await frame.screenshot({ path: join(SHOTS, `${name}.png`) });
}

const theme = (page: Page, mode: string) =>
  page.evaluate((m) => window.__shell.desk.runtime.commands.run(`desk.theme.${m}`), mode);

async function openStudio(page: Page): Promise<Locator> {
  await openShell(page, "?lang=en&endue=signed-in");
  await openAgentWindow(page, `.sidebar [data-endue-agent="${MISO}"]`);
  const view = page.locator(`[data-endue-agent-view="${MISO}"]`);
  await view.locator('[data-tab="studio"]').click();
  await expect(view.locator(".studio-name")).toHaveText("Miso");
  return view;
}

test("the profile and the prompt change in the window's inspector", async ({ page }) => {
  const view = await openStudio(page);
  await view.locator("[data-key=studio-profile]").click();
  const inspector = view.getByRole("dialog", { name: "Profile" });
  await expect(inspector).toBeVisible();
  const name = inspector.getByRole("textbox", { name: "Display Name" });
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("Miso");
  const save = inspector.getByRole("button", { name: "Save" });
  await expect(save).toBeDisabled();
  await inspector.getByRole("textbox", { name: "Role" }).fill("Plans my week and sorts my mail");
  await expect(save).toBeEnabled();
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    await shot(view, `1-profile-${scheme}`);
  }
  await save.click();
  await expect(inspector.getByRole("status")).toHaveText("Saved");
  await expect(save).toBeDisabled();

  await view.locator("[data-key=studio-sheet-prompt]").click();
  const prompt = view.getByRole("dialog", { name: "Prompt" });
  await expect(prompt.locator("[data-rev]")).toHaveText("Active rev 1");
  await prompt.locator("[data-field=content]").fill("Answer in English, with sources.");
  await prompt.getByRole("button", { name: "Save" }).click();
  await expect(prompt.locator("[data-rev]")).toHaveText("Active rev 2");
  await expect(prompt.locator("[data-revision]")).toHaveCount(2);
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    await shot(view, `2-prompt-${scheme}`);
  }
  await page.keyboard.press("Escape");
  await expect(prompt).toBeHidden();
});

test("the model and the settings change in the window's inspector", async ({ page }) => {
  const view = await openStudio(page);
  await view.locator("[data-key=studio-sheet-model]").click();
  const model = view.getByRole("dialog", { name: "Model" });
  const choice = model.getByRole("combobox", { name: "Default chat model" });
  await expect(choice).toHaveValue("anthropic/claude-sonnet-4.5");
  await choice.selectOption("openai/gpt-5.1");
  await model.getByRole("button", { name: "Save" }).click();
  await expect(model.getByRole("status")).toHaveText("Saved");
  await shot(view, "3-model-dark");
  // The inspector lies over the right of the board in a window this wide: close it first.
  await page.keyboard.press("Escape");
  await expect(model).toBeHidden();

  await view.locator("[data-key=studio-foot-settings]").click();
  const settings = view.getByRole("dialog", { name: "Settings" });
  await settings.getByRole("radio", { name: /Unlisted/ }).check();
  await settings.getByRole("button", { name: "Save" }).click();
  await expect(settings.getByRole("status")).toHaveText("Saved");
  await settings.getByRole("button", { name: "Delete Agent" }).click();
  await expect(settings.locator("[data-group=delete]")).toContainText("Delete Miso?");
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    await shot(view, `4-settings-${scheme}`);
  }
  await settings.getByRole("button", { name: "Cancel" }).first().click();
  await expect(settings.getByRole("button", { name: "Delete Agent" })).toBeVisible();
});

test("in a narrow window the inspector takes the width and fits", async ({ page }) => {
  const view = await openStudio(page);
  const id = await view.evaluate((el) =>
    el.closest("section.surface")?.getAttribute("data-surface"),
  );
  if (!id) throw new Error("The agent window is unavailable.");
  await page.evaluate((w) => window.__shell.wm.place(w, { x: 600, y: 180, w: 420, h: 620 }), id);
  await step(page, 600);
  await view.locator("[data-key=studio-profile]").click();
  const inspector = view.locator("[data-inspector]");
  await expect(inspector).toBeVisible();
  const fits = await inspector.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const main = el.parentElement?.getBoundingClientRect();
    return {
      inside: !!main && box.left >= main.left - 0.5 && box.right <= main.right + 0.5,
      over: el.scrollWidth - el.clientWidth,
    };
  });
  expect(fits.inside).toBe(true);
  expect(fits.over).toBeLessThanOrEqual(0);
  await shot(view, "5-narrow-light");
});

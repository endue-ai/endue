import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { DESK, openAgentWindow, openShell, step } from "./shell-helpers";

// An endue agent's traits, built-in tools and skills in its window's Studio inspector (ADR 0744):
// a trait switched, a tool group switched off, an installed skill added; in dark and light.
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

test("an agent's traits, tools and skills change in its window", async ({ page }) => {
  await openShell(page, "?lang=en&endue=signed-in");
  await openAgentWindow(page, `.sidebar [data-endue-agent="${MISO}"]`);
  const view = page.locator(`[data-endue-agent-view="${MISO}"]`);
  await view.locator('[data-tab="studio"]').click();

  await view.locator("[data-key=studio-sheet-trait]").click();
  const traits = view.getByRole("dialog", { name: "Trait" });
  const evolving = traits.getByRole("switch", { name: "Self-evolving" });
  await expect(evolving).not.toBeChecked();
  await evolving.check();
  await expect(evolving).toBeChecked();
  await expect(traits.getByRole("switch", { name: "Dream" })).toBeDisabled();
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    await shot(view, `9-traits-${scheme}`);
  }
  await page.keyboard.press("Escape");

  await view.locator("[data-key=studio-sheet-tools]").click();
  const tools = view.getByRole("dialog", { name: "Built-in tools" });
  const devices = tools.getByRole("switch", { name: "Devices" });
  await devices.uncheck();
  await expect(devices).not.toBeChecked();
  await shot(view, "10-tools-light");
  await page.keyboard.press("Escape");

  await view.locator("[data-key=studio-sheet-skills]").click();
  const skills = view.getByRole("dialog", { name: "Skills" });
  await skills.getByRole("button", { name: "+ Add" }).click();
  await skills.locator("[data-installed=sk_brief]").getByRole("button", { name: "Add" }).click();
  await expect(skills.getByRole("switch", { name: "Morning brief" })).toBeChecked();
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    await shot(view, `11-skills-${scheme}`);
  }
});

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { DESK, openAgentWindow, openShell, step } from "./shell-helpers";

// The rest of an endue agent's sheet, in its window's Studio inspector (ADR 0748): its character,
// a built-in wallpaper chosen, the files it made and its workspace; in dark and light.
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

test("the rest of an agent's sheet opens in its window", async ({ page }) => {
  await openShell(page, "?lang=en&endue=signed-in");
  await openAgentWindow(page, `.sidebar [data-endue-agent="${MISO}"]`);
  const view = page.locator(`[data-endue-agent-view="${MISO}"]`);
  await view.locator('[data-tab="studio"]').click();

  await view.locator("[data-key=studio-character]").click();
  const character = view.getByRole("dialog", { name: "Character" });
  await expect(character.locator("[data-character] img")).toBeVisible();
  await shot(view, "19-character-light");
  await character.locator("[data-action=inspect-close]").click();

  await view.locator("[data-key=studio-sheet-wallpaper]").click();
  const wallpaper = view.getByRole("dialog", { name: "Wallpaper" });
  await expect(wallpaper.locator("[data-wallpaper-now] .studio-insp-label")).toHaveText(
    "Constellation",
  );
  await wallpaper.locator("[data-action=sh-wallpaper-nebula]").click();
  await expect(wallpaper.locator("[data-wallpaper-now] .studio-insp-label")).toHaveText("Nebula");
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    await shot(view, `20-wallpaper-${scheme}`);
  }
  await wallpaper.locator("[data-action=inspect-close]").click();

  await view.locator("[data-key=studio-row-outputs]").click();
  await view.locator("[data-key=studio-outputs-outputs]").click();
  const outputs = view.getByRole("dialog", { name: "Outputs" });
  await expect(outputs.locator("[data-output] .studio-insp-label")).toHaveText([
    "week-plan.md",
    "inbox-summary.pdf",
    "calendar.png",
    "contacts.csv",
  ]);
  await shot(view, "21-outputs-light");
  await outputs.locator("[data-action=inspect-close]").click();

  await view.locator("[data-key=studio-outputs-workspace]").click();
  const workspace = view.getByRole("dialog", { name: "Workspace" });
  await expect(workspace.locator("[data-none]")).toHaveText(
    "Files show up here once the agent first uses its Computer.",
  );
});

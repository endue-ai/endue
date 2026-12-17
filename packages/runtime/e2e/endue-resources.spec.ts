import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { DESK, openAgentWindow, openShell, step } from "./shell-helpers";

// An endue agent's connectors and devices in its window's Studio inspector (ADR 0745): one of the
// person's connections added and switched off; the attached device made the default; in dark and
// light.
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

test("an agent's connectors and devices change in its window", async ({ page }) => {
  await openShell(page, "?lang=en&endue=signed-in");
  await openAgentWindow(page, `.sidebar [data-endue-agent="${MISO}"]`);
  const view = page.locator(`[data-endue-agent-view="${MISO}"]`);
  await view.locator('[data-tab="studio"]').click();

  await view.locator("[data-key=studio-connectors-add]").click();
  const connectors = view.getByRole("dialog", { name: "Connectors" });
  await connectors.getByRole("button", { name: "+ Add" }).click();
  await connectors
    .locator("[data-connection=conn_notion]")
    .getByRole("button", { name: "Add" })
    .click();
  const notion = connectors.getByRole("switch", { name: "Notion" });
  await expect(notion).toBeChecked();
  await notion.uncheck();
  await expect(notion).not.toBeChecked();
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    await shot(view, `12-connectors-${scheme}`);
  }
  await page.keyboard.press("Escape");

  await view.locator("[data-key=studio-row-devices]").click();
  const devices = view.getByRole("dialog", { name: "Devices" });
  await expect(devices.locator("[data-device] .studio-insp-label")).toHaveText(["MacBook"]);
  await devices.getByRole("button", { name: "Make default" }).click();
  await expect(devices.locator("[data-default]")).toHaveText("Default");
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    await shot(view, `13-devices-${scheme}`);
  }
});

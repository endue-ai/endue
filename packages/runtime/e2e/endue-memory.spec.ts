import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { DESK, openAgentWindow, openShell, step } from "./shell-helpers";

// An endue agent's memory in its window's Studio inspector (ADR 0743): endue.ai's groups, a memory
// added with its kind, key and pin, a row pinned and a promise moved on; in dark and light.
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

test("an agent's memory is read and changed in its window", async ({ page }) => {
  await openShell(page, "?lang=en&endue=signed-in");
  await openAgentWindow(page, `.sidebar [data-endue-agent="${MISO}"]`);
  const view = page.locator(`[data-endue-agent-view="${MISO}"]`);
  await view.locator('[data-tab="studio"]').click();
  await view.locator("[data-key=studio-sheet-memory]").click();
  const memory = view.getByRole("dialog", { name: "Memory" });
  await expect(memory.locator("[data-group] > h3")).toHaveText([
    "Commitments",
    "Knowledge",
    "Log",
    "Archived",
  ]);
  await expect(memory.locator("[data-total]")).toContainText("13 total");
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    await shot(view, `6-memory-${scheme}`);
  }

  await memory.getByRole("button", { name: "+ Add" }).click();
  const form = memory.getByRole("form", { name: "Add memory" });
  await form.getByLabel("Type").selectOption("procedural");
  await form.getByLabel("Key").fill("tone");
  await form.getByLabel("Content").fill("Keep the tone warm.");
  await form.getByRole("checkbox").check();
  await shot(view, "7-memory-add-light");
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(form).toBeHidden();
  await expect(memory.locator("[data-group=knowledge] .studio-mem-text").first()).toHaveText(
    /Keep the tone warm\.|Put a source link on every summary\./,
  );
  await expect(memory.locator("[data-group=knowledge]")).toContainText("Keep the tone warm.");

  const report = memory.locator("[data-memory=mem_sample001]");
  await report.getByRole("button", { name: "Advance" }).click();
  await expect(report.locator("[data-status]")).toHaveText("In progress");
  await report.getByRole("button", { name: "Complete" }).click();
  await expect(report.locator("[data-status]")).toHaveText("Done");
  await memory.getByRole("searchbox", { name: "Search memories…" }).fill("green");
  await expect(memory.locator(".studio-mem-text")).toHaveText(["Likes green tea."]);
  await shot(view, "8-memory-search-light");
});

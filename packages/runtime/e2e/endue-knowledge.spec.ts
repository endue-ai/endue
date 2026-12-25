import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { DESK, openAgentWindow, openShell, step } from "./shell-helpers";

// An endue agent's documents in its window's Studio inspector (ADR 0746): the board's Documents line
// opens them; a document added, opened and excluded from answers; in dark and light.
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

test("an agent's documents are read and changed in its window", async ({ page }) => {
  await openShell(page, "?lang=en&endue=signed-in");
  await openAgentWindow(page, `.sidebar [data-endue-agent="${MISO}"]`);
  const view = page.locator(`[data-endue-agent-view="${MISO}"]`);
  await view.locator('[data-tab="studio"]').click();
  await view.locator("[data-key=studio-sheet-knowledge]").click();
  const docs = view.getByRole("dialog", { name: "Documents" });
  await expect(docs.locator("[data-document=kd_sample1] [data-doc-state]")).toHaveText(
    "Searchable",
  );

  await docs.getByRole("button", { name: "Add document" }).click();
  const form = docs.getByRole("form", { name: "Add document" });
  await form.getByLabel("Title").fill("Office hours");
  await form.getByLabel("Content").fill("We answer from 9 to 18, Monday to Friday.");
  await shot(view, "14-documents-add-light");
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(form).toBeHidden();
  await expect(docs.locator("[data-document] .studio-insp-label").first()).toHaveText(
    "Office hours",
  );

  const refund = docs.locator("[data-document=kd_sample1]");
  await refund.getByRole("button", { name: "Source" }).click();
  await expect(refund.locator("pre")).toContainText("Refunds within 14 days");
  await refund.getByRole("switch").uncheck();
  await expect(refund.locator("[data-doc-state]")).toHaveText("Excluded");
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    await shot(view, `15-documents-${scheme}`);
  }
});

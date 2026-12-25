import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { DESK, openAgentWindow, openShell, step } from "./shell-helpers";

// A request's conditions in an endue agent's composer (ADR 0730): the "⋯" panel sets Chrome, Slides
// and "Ask every time", the line goes with them, and the line above the field names them. In dark
// and light.
test.use({ viewport: DESK });

const MISO = "ag_sample0000000000000000001";
/** Where the PR's frames go, when asked: `CONDITIONS_SHOTS=<dir>`. */
const SHOTS = process.env.CONDITIONS_SHOTS;

async function shot(view: Locator, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const frame = view.locator("xpath=ancestor::section[contains(@class,'surface')]");
  await frame.screenshot({ path: join(SHOTS, `${name}.png`) });
}

async function openMiso(page: Page): Promise<Locator> {
  await openShell(page, "?lang=en&endue=signed-in");
  await openAgentWindow(page, `.sidebar [data-endue-agent="${MISO}"]`);
  const view = page.locator(`[data-endue-agent-view="${MISO}"]`);
  await expect(view.locator(".thread-bubble").first()).toBeVisible();
  return view;
}

test("the composer's conditions go with a line, in dark and light", async ({ page }) => {
  const view = await openMiso(page);
  await view.getByRole("button", { name: "Request conditions" }).click();
  const panel = view.getByRole("dialog", { name: "Request conditions" });
  await expect(panel).toBeVisible();
  await expect(panel.locator("#cond-model option").first()).toHaveText(
    "claude-sonnet-4.5 · default",
  );
  await panel.locator("[data-environment=chrome]").click();
  await panel.locator("#cond-format").selectOption("presentation");
  await panel.locator("[data-level=ask]").click();
  await step(page, 200);
  await expect(view.locator("[data-conditions]")).toHaveText("Chrome · Slides · Ask every time");
  for (const scheme of ["dark", "light"]) {
    await page.evaluate(
      (mode) => window.__shell.desk.runtime.commands.run(`desk.theme.${mode}`),
      scheme,
    );
    await step(page, 200);
    await expect(panel).toBeVisible();
    await shot(view, `conditions-${scheme}`);
  }
  await page.keyboard.press("Escape");
  const field = view.getByRole("textbox", { name: "Reply to Miso" });
  await field.fill("Make the quarterly deck");
  await field.press("Enter");
  await step(page, 200);
  const line = await page.evaluate(() => window.__shell.bridge.fake.thread.lines.at(-1));
  expect(line).toMatchObject({
    text: "Make the quarterly deck",
    environment: "chrome",
    outputFormat: "presentation",
  });
});

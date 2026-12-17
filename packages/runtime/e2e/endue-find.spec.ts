import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { DESK, openAgentWindow, openShell, step } from "./shell-helpers";

// Find in an endue agent's conversation and its pinned messages (ADR 0750): the head's Find opens
// the bar, a match is counted and marked, a message is pinned and listed; in dark and light.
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

test("a conversation is searched and a message pinned in an agent's window", async ({ page }) => {
  await openShell(page, "?lang=en&endue=signed-in");
  await openAgentWindow(page, `.sidebar [data-endue-agent="${MISO}"]`);
  const view = page.locator(`[data-endue-agent-view="${MISO}"]`);
  await expect(view.locator("[data-action=find-open]")).toBeVisible();
  await shot(view, "21-thread-light");
  await view.locator("[data-action=find-open]").click();
  const bar = view.getByRole("search", { name: "Find in conversation" });
  await bar.getByRole("searchbox").fill("found");
  await expect(bar.locator("[data-find-count]")).toHaveText("1 / 1");
  await expect(bar.locator("[data-find-snippet] mark")).toHaveText("found");
  await expect(view.locator(".thread-row[data-found]")).toBeVisible();
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    await shot(view, `22-find-${scheme}`);
  }
  await bar.getByRole("button", { name: "Close find" }).click();

  const answer = view.locator(".thread-row.is-agent[data-message]").first();
  await answer.hover();
  await answer.getByRole("button", { name: "Pin message" }).click();
  await expect(answer.locator("[data-pinned]")).toHaveText("Pinned");
  await view.locator("[data-action=pins-open]").click();
  const pins = view.getByRole("region", { name: "Pinned messages" });
  await expect(pins.locator("[data-pin]")).toHaveCount(1);
  await shot(view, "23-pins-light");
});

test("a conversation is rewound from a message in an agent's window (ADR 0751)", async ({
  page,
}) => {
  await openShell(page, "?lang=en&endue=signed-in");
  await openAgentWindow(page, `.sidebar [data-endue-agent="${MISO}"]`);
  const view = page.locator(`[data-endue-agent-view="${MISO}"]`);
  const mine = view.locator(".thread-row.is-mine[data-message]").last();
  await mine.hover();
  await mine.getByRole("button", { name: "Rewind from here" }).click();
  const ask = view.getByRole("alertdialog", { name: "Rewind from here" });
  await expect(ask).toContainText("Your message goes back into the input");
  await shot(view, "24-rewind-light");
  await ask.getByRole("button", { name: "Rewind", exact: true }).click();
  await expect(ask).toBeHidden();
  await expect(view.locator(".thread-field")).toHaveValue("Thanks. Can you go on?");
});

test("the / palette names a skill command in an agent's composer (ADR 0752)", async ({ page }) => {
  await openShell(page, "?lang=en&endue=signed-in");
  await openAgentWindow(page, `.sidebar [data-endue-agent="${MISO}"]`);
  const view = page.locator(`[data-endue-agent-view="${MISO}"]`);
  const field = view.locator("[data-key=thread-field]");
  await field.fill("/");
  const palette = view.getByRole("listbox", { name: "Commands" });
  await expect(palette.getByRole("option")).toHaveCount(4);
  await shot(view, "25-palette-light");
  await field.pressSequentially("news b");
  await expect(palette.getByRole("option")).toHaveText([/\/news brief/]);
  await field.press("Enter");
  await expect(field).toHaveValue("/news brief ");
  await expect(palette).toBeHidden();
});

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { DESK, openAgentWindow, openShell, step } from "./shell-helpers";

// How requests reach an endue agent, in its window's Studio inspector (ADR 0747): a channel turned
// off, Live published after asking, a key issued and its secret shown once, MCP runs switched; in
// dark and light.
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

/** Close the inspector, which lies over the board in a narrow window, unfold a row of the board's
 * left column and press one of its actions. */
async function openRow(view: Locator, row: string, action: string): Promise<void> {
  const close = view.locator("[data-action=inspect-close]");
  if (await close.isVisible()) await close.click();
  await view.locator(`[data-key=studio-row-${row}]`).click();
  await view.locator(`[data-key=studio-${row}-${action}]`).click();
}

test("how requests reach an agent changes in its window", async ({ page }) => {
  await openShell(page, "?lang=en&endue=signed-in");
  await openAgentWindow(page, `.sidebar [data-endue-agent="${MISO}"]`);
  const view = page.locator(`[data-endue-agent-view="${MISO}"]`);
  await view.locator('[data-tab="studio"]').click();

  await openRow(view, "channel", "add");
  const channel = view.getByRole("dialog", { name: "Channel" });
  const acme = channel.locator("[data-channel=cp_sample1]");
  await expect(acme.locator("[data-channel-status]")).toHaveText("Connected");
  await acme.getByRole("switch").uncheck();
  await expect(acme.locator("[data-channel-status]")).toHaveText("Off");
  await shot(view, "16-channel-light");

  await openRow(view, "live", "details");
  const live = view.getByRole("dialog", { name: "Live" });
  await live.getByRole("switch").check();
  await expect(live.getByText("Publish this agent on endue.live?")).toBeVisible();
  await live.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(live.locator("[data-live-address] code")).toHaveText("endue.live/@miso");
  await expect(view.locator("[data-row=live]")).toHaveAttribute("data-state", "on");

  await openRow(view, "api", "add");
  const api = view.getByRole("dialog", { name: "API" });
  await expect(api.locator("[data-endpoint] > code")).toHaveText(
    `https://api.endue.ai/api/public/v1/agents/${MISO}/invoke`,
  );
  await api.getByRole("button", { name: "Issue key" }).click();
  const form = api.getByRole("form", { name: "Issue key" });
  await form.getByLabel("Key name (what it’s used for)").fill("Back office");
  await form.getByLabel("Expiration").selectOption("90");
  await form.getByRole("button", { name: "Issue", exact: true }).click();
  const secret = api.getByLabel("Issued API key");
  await expect(secret).toHaveValue(/^sk_stub_/);
  await expect(api.locator("pre")).toContainText(await secret.inputValue());
  for (const scheme of ["dark", "light"]) {
    await theme(page, scheme);
    await step(page, 200);
    await shot(view, `17-api-${scheme}`);
  }
  await api.locator("[data-action=rc-key-close]").click();
  await expect(secret).toBeHidden();

  await openRow(view, "mcp", "details");
  const mcp = view.getByRole("dialog", { name: "MCP" });
  const assets = mcp.locator("[data-switch=mcp-assets]");
  await expect(assets).toBeDisabled();
  await mcp.locator("[data-switch=mcp]").check();
  await expect(assets).toBeEnabled();
  await expect(view.locator("[data-row=mcp]")).toHaveAttribute("data-state", "on");
  await shot(view, "18-mcp-light");
});

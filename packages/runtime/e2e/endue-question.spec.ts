import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { DESK, openAgentWindow, openShell, step } from "./shell-helpers";

// An endue agent's question in its window (ADR 0729): when the run stops on an approval, the
// window shows endue.ai's card, the person answers it there, the card folds to its answer and the
// run goes on. In dark and light.
test.use({ viewport: DESK });

const MISO = "ag_sample0000000000000000001";
/** Where the PR's frames go, when asked: `QUESTION_SHOTS=<dir>`. */
const SHOTS = process.env.QUESTION_SHOTS;

async function shot(view: Locator, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const frame = view.locator("xpath=ancestor::section[contains(@class,'surface')]");
  await frame.screenshot({ path: join(SHOTS, `${name}.png`) });
}

async function openMiso(page: Page, query: string): Promise<Locator> {
  await openShell(page, query);
  await openAgentWindow(page, `.sidebar [data-endue-agent="${MISO}"]`);
  const view = page.locator(`[data-endue-agent-view="${MISO}"]`);
  await expect(view.locator(".thread-bubble").first()).toBeVisible();
  return view;
}

test("an agent's approval is answered in its window, in dark and light", async ({ page }) => {
  const view = await openMiso(page, "?lang=en&endue=signed-in");
  await page.evaluate(() => window.__shell.bridge.fake.thread.hold());
  const field = view.getByRole("textbox", { name: "Reply to Miso" });
  await field.fill("Invite the team to Thursday's review");
  await field.press("Enter");
  await step(page, 200);
  await page.evaluate(() => {
    const run = window.__shell.bridge.fake.thread.held();
    run?.delta("I have the guest list. Before I send it:");
    run?.needs("Send the invitation to 4 people?", {
      correlationId: "call_ask_1",
      kind: "approval",
      text: "Send the invitation to 4 people?",
      options: [
        { value: "approve", label: "Send" },
        { value: "cancel", label: "Cancel" },
      ],
      multi: false,
      approve: "approve",
      safe: "cancel",
      always: true,
    });
  });
  const card = view.locator(".ask-card[data-question=approval]");
  await expect(card.locator(".ask-question")).toHaveText("Send the invitation to 4 people?");
  // One go-ahead, kept for the agent where the question offers it (ADR 0941).
  await expect(card.getByRole("button")).toHaveText(["Send", "Cancel"]);
  await expect(card.locator(".ask-lasts")).toContainText("90 days");
  for (const scheme of ["dark", "light"]) {
    await page.evaluate(
      (mode) => window.__shell.desk.runtime.commands.run(`desk.theme.${mode}`),
      scheme,
    );
    await step(page, 200);
    await expect(card).toBeVisible();
    await shot(view, `approval-${scheme}`);
  }
  await card.getByRole("button", { name: "Send", exact: true }).click();
  await step(page, 200);
  await expect(view.locator(".ask-card.is-answered .ask-answer-words")).toHaveText("Send");
  await expect(view.locator(".thread-prose p").last()).toHaveText("Here is what I found.");
  const answers = await page.evaluate(() => window.__shell.bridge.fake.thread.answers);
  expect(answers).toEqual([
    expect.objectContaining({
      agentId: MISO,
      correlationId: "call_ask_1",
      selected: "approve",
      always: true,
    }),
  ]);
  await shot(view, "answered");
});

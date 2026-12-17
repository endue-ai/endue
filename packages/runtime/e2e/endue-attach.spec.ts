import { expect, test } from "@playwright/test";
import { DESK, openAgentWindow, openShell, step } from "./shell-helpers";

// Files go with a line to an endue agent (ADR 0740): a file pasted into the composer shows as a
// chip, goes with the line, and the sent message says it carried one.
test.use({ viewport: DESK });

const MISO = "ag_sample0000000000000000001";

test("a pasted file goes with the line to an endue agent", async ({ page }) => {
  await openShell(page, "?lang=en&endue=signed-in");
  await openAgentWindow(page, `.sidebar [data-endue-agent="${MISO}"]`);
  const view = page.locator(`[data-endue-agent-view="${MISO}"]`);
  await expect(view.locator(".thread-bubble").first()).toBeVisible();
  const field = view.getByRole("textbox", { name: "Reply to Miso" });
  await field.evaluate((el) => {
    const data = new DataTransfer();
    data.items.add(new File(["quote total 1,200"], "quote.txt", { type: "text/plain" }));
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
  });
  await expect(view.locator(".thread-attached-name")).toHaveText(["quote.txt"]);
  await field.fill("Sum this quote");
  await field.press("Enter");
  await step(page, 200);
  await expect(view.locator(".thread-attached-name")).toHaveCount(0);
  await expect(view.locator("[data-attachments]").last()).toHaveText("1 attached");
  const line = await page.evaluate(() => window.__shell.bridge.fake.thread.lines.at(-1));
  expect(line?.attachments).toEqual([
    { name: "quote.txt", mediaType: "text/plain", data: btoa("quote total 1,200") },
  ]);
});

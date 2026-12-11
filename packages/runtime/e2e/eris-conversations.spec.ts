import { expect, type FrameLocator, type Page, test } from "@playwright/test";

// Eris's conversations window (#1156, ADR 0575) on the browser stub, whose fixture keeps each line
// said and its echo as the core keeps conversations (brain.conversations.*, ADR 0506): the Eris
// app's Conversations tab lists them newest first, searches them, opens one and goes on in it,
// starts a new one and deletes one; it has no field to talk to Eris in.

async function open(page: Page): Promise<FrameLocator> {
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.goto("/onboarding.html?apps=eris&brain=echo");
  await page.waitForFunction(() => window.__desk !== undefined);
  const frame = page.frameLocator('[data-surface="endue.eris"] iframe');
  await expect(frame.locator("#say")).toHaveJSProperty("inert", false);
  return frame;
}

const said = (page: Page) =>
  page.evaluate(
    () => window.__desk.stub.log.filter((entry) => entry.request.method === "brain.say").length,
  );

/** Say `text` on the Now tab's field and let the echo complete. */
async function send(page: Page, frame: FrameLocator, text: string) {
  const before = await said(page);
  const input = frame.getByLabel("Talk to Eris");
  await input.fill(text);
  await input.press("Enter");
  await page.clock.runFor(0);
  await expect.poll(() => said(page)).toBe(before + 1);
  await page.clock.runFor(1600);
}

const titles = (frame: FrameLocator) => frame.locator("#list [data-conversation] .desk-list-title");

test("the window lists, searches, opens, resumes, starts and deletes conversations", async ({
  page,
}) => {
  const frame = await open(page);
  await send(page, frame, "plan the trip to Busan");
  await send(page, frame, "and book the KTX train");

  const tabs = frame.getByRole("tablist");
  await tabs.getByRole("tab", { name: "Conversations" }).click();
  await expect(titles(frame)).toHaveText(["plan the trip to Busan"]);
  await frame.getByRole("button", { name: "New conversation" }).click();
  await tabs.getByRole("tab", { name: "Now" }).click();
  await expect(frame.getByRole("region", { name: "Conversation history" })).toHaveText("");
  await send(page, frame, "remind me about Jeju");

  await tabs.getByRole("tab", { name: "Conversations" }).click();
  await expect(titles(frame)).toHaveText(["remind me about Jeju", "plan the trip to Busan"]);
  await expect(frame.locator('#list [aria-current="true"] .desk-list-title')).toHaveText(
    "remind me about Jeju",
  );
  // The window has no field to talk to Eris in: only its search.
  await expect(frame.locator("#conversations").locator("input, textarea")).toHaveCount(1);

  await frame.getByRole("searchbox", { name: "Search conversations" }).fill("ktx");
  await page.clock.runFor(300);
  await expect(titles(frame)).toHaveText(["plan the trip to Busan"]);
  await expect(frame.locator("#list .desk-list-desc")).toHaveText(["and book the KTX train"]);

  await titles(frame).first().click();
  await expect(frame.locator("#opened-title")).toHaveText("plan the trip to Busan");
  await expect(frame.locator("#lines article p")).toHaveText([
    "plan the trip to Busan",
    "plan the trip to Busan",
    "and book the KTX train",
    "and book the KTX train",
  ]);
  await frame.getByRole("button", { name: "Continue" }).click();
  await expect(frame.locator("#opened-status")).toHaveText(
    "Eris goes on in this conversation with what you say next.",
  );
  const resumed = await page.evaluate(() =>
    window.__desk.stub.log
      .filter((entry) => entry.request.method === "brain.conversations.resume")
      .map((entry) => [entry.caller, entry.request.params]),
  );
  expect(resumed).toEqual([
    ["endue.eris", { conversationId: "c-1", scope: { permission: "brain:converse" } }],
  ]);

  // The Now tab reads the conversation she goes on in from the store.
  await tabs.getByRole("tab", { name: "Now" }).click();
  await expect(
    frame.getByRole("region", { name: "Conversation history" }).locator("article p"),
  ).toHaveText([
    "plan the trip to Busan",
    "plan the trip to Busan",
    "and book the KTX train",
    "and book the KTX train",
  ]);

  // The desk opens the window at a conversation, as Show what Eris said does.
  await page.evaluate(() =>
    window.__desk.runtime.apps?.command("endue.eris", "endue.eris.conversations", {
      conversation: "c-2",
    }),
  );
  await expect(tabs.getByRole("tab", { name: "Conversations" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(frame.locator("#opened-title")).toHaveText("remind me about Jeju");
  await frame.getByRole("button", { name: "Delete" }).click();
  await frame.getByRole("button", { name: "Delete conversation" }).click();
  await expect(frame.locator("#opened")).toBeHidden();
  await frame.getByRole("searchbox", { name: "Search conversations" }).fill("");
  await page.clock.runFor(300);
  await expect(titles(frame)).toHaveText(["plan the trip to Busan"]);
});

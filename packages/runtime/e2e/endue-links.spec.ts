import { expect, test } from "@playwright/test";
import { openShell, step } from "./shell-helpers";

// Where an endue agent's conversation opens (ADR 0774): "Open conversation" on work Eris handed to
// an endue agent opens the agent's window on the desk, on that conversation; with ⌘ (Ctrl off a
// Mac) it opens on endue.ai in the system browser instead.
test("Open conversation opens the agent's window on it, and ⌘ opens endue.ai", async ({ page }) => {
  await openShell(page, "?lang=en&reduced=1&endue=signed-in&holdHelpers=1");
  const agent = await page.evaluate(async () => {
    const { desk, bridge } = window.__shell;
    const [first] = (await bridge.studio?.agents()) ?? [];
    if (!first) throw new Error("missing registered agent");
    await desk.runtime.commands.run(
      "desk.eris.delegate",
      { tasks: [{ source: "endue", agent: first.id, task: "First outline" }] },
      "agent:eris",
    );
    return first.id;
  });
  await page.evaluate(() => window.dispatchEvent(new Event("finish-helper")));
  await expect
    .poll(() =>
      page.evaluate(() => window.__shell.desk.store.get().helpers.map((r) => r.conversationUrl)),
    )
    .toEqual([expect.stringMatching(/^https:\/\/endue\.ai\/agents\/.+\/conversations\/.+$/)]);
  const url = await page.evaluate(
    () => window.__shell.desk.store.get().helpers[0]?.conversationUrl ?? "",
  );
  const conversation = decodeURIComponent(url.split("/conversations/")[1] ?? "");
  await step(page, 1500);

  const show = () =>
    page.evaluate(() => window.__shell.desk.runtime.commands.run("desk.eris.helpers"));
  await show();
  const panel = page.getByRole("dialog", { name: "Eris’s agents" });
  await expect(panel).toBeVisible();
  const open = panel.getByRole("button", { name: "Open conversation" });

  // Which conversations the agent's window reads, as it reads them.
  await page.evaluate(() => {
    const thread = window.__shell.bridge.studio?.thread;
    if (!thread) throw new Error("missing studio.thread");
    const read = thread.messages.bind(thread);
    const seen: string[] = [];
    Object.assign(window, { readConversations: seen });
    thread.messages = (id, before) => {
      seen.push(id);
      return read(id, before);
    };
  });
  const reads = () =>
    page.evaluate(() => (window as unknown as { readConversations: string[] }).readConversations);

  // A plain press: the agent's window, on the conversation the work went on in.
  await open.click();
  const view = page.locator(`[data-endue-agent-view="${agent}"]`);
  await expect(view).toBeVisible();
  // It reads that conversation, not the agent's newest ("Move Friday's dentist").
  await expect.poll(reads).toEqual([conversation]);
  await expect(view.locator(".thread-bubble")).toHaveCount(0);
  expect(await page.evaluate(() => window.__shell.bridge.fake.opened)).toEqual([]);

  // ⌘ (Ctrl off a Mac): endue.ai's page in the system browser.
  await show();
  await expect(panel).toBeVisible();
  // The fixture's desk is a Mac's.
  await open.click({ modifiers: ["Meta"] });
  await expect.poll(() => page.evaluate(() => window.__shell.bridge.fake.opened)).toEqual([url]);
});

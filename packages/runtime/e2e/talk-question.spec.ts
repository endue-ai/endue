// What the talk line asks (ADR 0755): one of many that a command or an app asks for, a command's
// values, and the answers to Eris's question, all as rows of the line's list under what is asked.
// The palette's window stays away while the line can ask; under a dialog it asks instead.
import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell, step } from "./shell-helpers";

test.use({ viewport: DESK });

const input = (page: Page) => page.locator("#composer-input");
const heading = (page: Page) => page.locator(".composer-heading");
const labels = (page: Page) => page.locator(".composer-list .composer-label");
const palette = (page: Page) => page.locator('[data-surface="desk.palette"]');
const ITEMS = [
  { id: "save", label: "Save, then close" },
  { id: "discard", label: "Close without saving" },
  { id: "keep", label: "Keep it open" },
];

/** Ask one of many as any app does, through the palette; what was picked lands in `__picked`. */
const ask = (page: Page, args: unknown) =>
  page.evaluate((a) => {
    const w = window as unknown as { __picked?: string };
    delete w.__picked;
    void window.__shell.desk.runtime.commands.run("desk.palette.pick", a).then(
      (id) => (w.__picked = String(id)),
      (e: Error) => (w.__picked = `cancelled ${e.message.includes("cancelled")}`),
    );
  }, args);
const picked = (page: Page) =>
  page.evaluate(() => (window as unknown as { __picked?: string }).__picked);

test.beforeEach(async ({ page }) => {
  await openShell(page, "?lang=en");
  await expect
    .poll(() => page.evaluate(() => window.__shell.desk.runtime.commands.has("desk.palette.pick")))
    .toBe(true);
});

test("one of many is asked on the line, narrowed as typed, and Enter picks", async ({ page }) => {
  await ask(page, { title: "Counter has unsaved changes", items: ITEMS });
  await expect(heading(page)).toHaveText("Counter has unsaved changes");
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveAttribute("placeholder", "Pick one, or type to narrow");
  await expect(labels(page)).toHaveText(ITEMS.map((i) => i.label));
  await expect(palette(page)).toBeHidden();
  // One tray holds the question, its rows and the line.
  await expect(page.locator(".talk-pill")).toHaveAttribute("data-question", "");
  await expect(page.locator(".talk-pill")).toHaveAttribute("data-listed", "");
  await page.keyboard.type("keep");
  await expect(labels(page)).toHaveText(["Keep it open"]);
  await page.keyboard.press("Enter");
  await expect.poll(() => picked(page)).toBe("keep");
  await expect(heading(page)).toHaveCount(0);
  await expect(page.locator(".talk-pill")).not.toHaveAttribute("data-state", "edit");
});

test("Escape cancels it, and what the line held comes back", async ({ page }) => {
  await page.keyboard.press("Enter");
  await page.keyboard.type("a line half written");
  await ask(page, { title: "Which side?", items: [{ id: "left", label: "Left" }] });
  await expect(heading(page)).toHaveText("Which side?");
  await expect(input(page)).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect.poll(() => picked(page)).toBe("cancelled true");
  await expect(input(page)).toHaveValue("a line half written");
  await expect(input(page)).toBeFocused();
});

test("under a dialog the line declines, and the palette's window asks", async ({ page }) => {
  await page.keyboard.press("Meta+,");
  await expect(page.locator("dialog.desk-settings")).toBeVisible();
  await ask(page, { title: "Which side?", items: [{ id: "left", label: "Left" }] });
  await expect(palette(page)).toBeVisible();
  await expect(heading(page)).toHaveCount(0);
  await page
    .frameLocator('[data-surface="desk.palette"] iframe')
    .getByTestId("query")
    .press("Enter");
  await expect.poll(() => picked(page)).toBe("left");
});

test("a command's values are asked on the line one at a time, then it runs", async ({ page }) => {
  await page.keyboard.press("Enter");
  await page.keyboard.type("sweep: choose");
  await step(page, 240);
  await expect(labels(page).first()).toHaveText("Sweep: choose what Cmd+drag does");
  await page.keyboard.press("Enter");
  await expect(heading(page)).toHaveText("Sweep: choose what Cmd+drag does · mode");
  await expect(labels(page)).toHaveText(["pan", "arrange", "ask", "select"]);
  await page.keyboard.type("sel");
  await page.keyboard.press("Enter");
  await expect
    .poll(() => page.evaluate(() => window.__shell.desk.store.get().sweep.mode))
    .toBe("select");
  await expect(heading(page)).toHaveCount(0);
});

test("her question offers its answers on the empty line, and a pick answers it", async ({
  page,
}) => {
  // The person is at the desk: a key was pressed (ADR 0500).
  await page.keyboard.press("Shift");
  const approval = (id: string, target: string) =>
    page.evaluate(
      ([approvalId, command]) =>
        window.__shell.stub.emit({
          event: "perm.approval",
          data: {
            approvalId,
            caller: "agent:codex",
            action: "cmd.invoke",
            permission: { permission: "cmd:invoke", ids: [command] },
            target: command,
          },
        } as never),
      [id, target] as const,
    );
  await approval("a-1", "endue.terminal.new");
  await page.locator(".talk-launch").click();
  await expect(page.locator(".talk-ask")).toBeVisible();
  await expect(labels(page)).toHaveText(["Yes", "No", "Later"]);
  // The card does not say the answers again while they are rows.
  await expect(page.locator(".talk-ask-hints")).toBeHidden();
  // None is chosen until an arrow moves; picked, the answer is said as a line.
  await expect(page.locator(".composer-option.is-selected")).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator(".talk-ask")).toBeHidden();
});

test("her question's buttons answer it with a press (ADR 0921)", async ({ page }) => {
  await page.keyboard.press("Shift");
  const approval = (id: string) =>
    page.evaluate(
      (approvalId) =>
        window.__shell.stub.emit({
          event: "perm.approval",
          data: {
            approvalId,
            caller: "agent:codex",
            action: "cmd.invoke",
            permission: { permission: "cmd:invoke", ids: ["endue.terminal.new"] },
            target: "endue.terminal.new",
          },
        } as never),
      id,
    );
  const answers = () =>
    page.evaluate(() =>
      window.__shell.stub.calls
        .filter((c) => c.method === "perm.approve")
        .map((c) => (c.params as { approvalId: string; answer: string }).answer),
    );
  const buttons = page.locator(".talk-ask-reply button");
  await approval("a-1");
  await expect(page.locator(".talk-ask")).toBeVisible();
  await expect(buttons).toHaveText(["Allow", "Don't allow", "Later"]);
  await expect(page.locator(".talk-ask-hints")).toBeHidden();
  await buttons.filter({ hasText: "Don't allow" }).click();
  await expect(page.locator(".talk-ask")).toBeHidden();
  await expect.poll(answers).toEqual(["deny"]);
  await approval("a-2");
  await expect(buttons.first()).toHaveText("Allow");
  await buttons.first().click();
  await expect(page.locator(".talk-ask")).toBeHidden();
  await expect.poll(answers).toEqual(["deny", "once"]);
});

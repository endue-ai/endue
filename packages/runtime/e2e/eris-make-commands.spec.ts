// The commands of an app Eris made (#1999, ADR 0947), on the shell page with local.todo
// (fixture/made.ts): its page answers add-task and count with desk.on. The person runs one from the
// talk line's list, where the desk is searched, and the app's window opens to answer it. Eris's call
// reaches the same handler: its result comes back to her, what the handler throws comes back as
// the failure, and she sees the commands as tools that change something, never read-only.
import { expect, type Page, test } from "@playwright/test";
import { MADE } from "./fixture/made";
import { DESK, openShell } from "./shell-helpers";

test.use({ viewport: DESK });

const ERIS = "agent:eris";
const window_ = (page: Page) => page.locator(`section.surface[data-surface="${MADE}"]`);
const tasks = (page: Page) =>
  page.frameLocator(`section.surface[data-surface="${MADE}"] iframe`).locator("#tasks li");

/** Eris invokes `id` with `args` and gets what the core answers her. */
const erisInvokes = (page: Page, id: string, args: Record<string, unknown> = {}) =>
  page.evaluate(
    async ([id, args, caller]) => {
      const { stub } = window.__shell;
      const answered = new Promise<Record<string, unknown>>((resolve) => {
        const off = stub.onEvent((event) => {
          if (event.event !== "cmd.answered" || event.data.id !== id) return;
          if (event.data.caller !== caller) return;
          off();
          resolve(event.data as unknown as Record<string, unknown>);
        });
      });
      const invoked = await stub.call(
        { id: 991, method: "cmd.invoke", params: { id, args } } as never,
        caller,
      );
      if (!(invoked as { ok: boolean }).ok) return invoked as unknown as Record<string, unknown>;
      return answered;
    },
    [id, args, ERIS] as const,
  );

test.beforeEach(async ({ page }) => {
  await openShell(page, "?made=1&lang=en");
  await expect
    .poll(() => page.evaluate(() => window.__shell.desk.runtime.commands.has("desk.palette.open")))
    .toBe(true);
});

test("the person runs a made app's command from the list, and its page answers it", async ({
  page,
}) => {
  await expect(window_(page)).toHaveCount(0);
  await page.keyboard.press("Meta+k");
  await expect(page.locator("#composer-input")).toBeFocused();
  await page.keyboard.type("Add a task");
  const option = page.getByRole("option").first();
  await expect(option.locator(".composer-label")).toHaveText("Add a task");
  await page.keyboard.press("Enter");
  await expect(window_(page)).toBeVisible();
  await expect(tasks(page)).toHaveText(["New task"]);
});

test("Eris's call reaches the same handler, with its result and its failure", async ({ page }) => {
  const tools = await page.evaluate(
    ({ eris, made }) =>
      window.__shell.stub.call(
        { id: 992, method: "cmd.tools", params: { query: made } } as never,
        eris,
      ),
    { eris: ERIS, made: MADE },
  );
  const listed = (
    tools as { result: { tools: Array<{ command: string; readOnly?: boolean }> } }
  ).result.tools.filter((tool) => tool.command.startsWith(`${MADE}.`));
  expect(listed.map((tool) => tool.command).sort()).toEqual([`${MADE}.add-task`, `${MADE}.count`]);
  for (const tool of listed) expect(tool.readOnly ?? false, tool.command).toBe(false);

  const added = await erisInvokes(page, `${MADE}.add-task`, { text: "Buy milk" });
  expect(added).toMatchObject({ ok: true, result: { added: "Buy milk", count: 1 } });
  await expect(window_(page)).toHaveCount(1);
  await expect(tasks(page)).toHaveText(["Buy milk"]);

  expect(await erisInvokes(page, `${MADE}.count`)).toMatchObject({
    ok: true,
    result: { count: 1 },
  });
  const refused = await erisInvokes(page, `${MADE}.add-task`, { text: "x".repeat(81) });
  expect(refused).toMatchObject({
    ok: false,
    error: { message: expect.stringContaining("at most 80 characters") },
  });
  await expect(tasks(page)).toHaveText(["Buy milk"]);
});

// A view over the whole desk (desk.universal, as Today and Chats at a glance draw in it) goes when
// the person asks for an app, whose window would open behind it: from the shortcut bar, the palette,
// the drawer or a command. A window that opens by itself leaves it.
import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell } from "./shell-helpers";

test.use({ viewport: DESK });

const VIEW = '[data-surface="desk.universal"]';
const COUNTER = "test.counter";
const counter = (page: Page) => page.locator(`section.surface[data-surface="${COUNTER}"]`);
const run = (page: Page, id: string, args?: object) =>
  page.evaluate(([command, given]) => window.__shell.desk.runtime.commands.run(command, given), [
    id,
    args,
  ] as const);
const change = (page: Page, kind: "disabled" | "enabled") =>
  page.evaluate(
    ([app, what]) =>
      window.__shell.stub.emit({
        event: "app.changed",
        data: { app, change: what, revision: 1 },
      }),
    [COUNTER, kind] as const,
  );
const inUse = (page: Page) => page.evaluate(() => window.__shell.desk.store.get().wm.focusedApp);

test.beforeEach(async ({ page }) => {
  await openShell(page, "?views=1&testApps=1&lang=en");
  await page.evaluate(() => window.__shell.desk.runtime.apps?.ready);
  await run(page, "desk.shortcuts.add", { app: COUNTER });
  await expect
    .poll(() =>
      page.evaluate(() => window.__shell.desk.runtime.commands.has("desk.universal.open")),
    )
    .toBe(true);
  const entries = [{ id: "a", title: "Design review" }];
  await run(page, "desk.universal.open", { data: { entries }, title: "Chats at a glance" });
  await expect(page.locator(VIEW)).toBeVisible();
});

test("an app's shortcut on the bar puts the view away and shows its window", async ({
  page,
}, info) => {
  await page.screenshot({ path: info.outputPath("view.png") });
  await page.locator(`#desk .shortcuts [data-shortcut="app:${COUNTER}"]`).click();
  await expect(page.locator(VIEW)).toBeHidden();
  await expect(counter(page)).toBeVisible();
  await expect.poll(() => inUse(page)).toBe(COUNTER);
  await page.screenshot({ path: info.outputPath("app.png") });
  // Closed as Escape closes it: the app draws it again when it is asked to.
  const frame = page.frameLocator(`${VIEW} iframe`);
  await expect(frame.locator("#root > desk-universal-view")).toHaveCount(0);
});

test("an app picked in the palette puts the view away", async ({ page }) => {
  await run(page, "desk.palette.open");
  const palette = page.frameLocator('[data-surface="desk.palette"] iframe');
  await expect(palette.getByTestId("query")).toBeFocused();
  await page.keyboard.type("Counter");
  await expect(palette.getByRole("option").first()).toContainText("Counter");
  await expect(page.locator(VIEW)).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator(VIEW)).toBeHidden();
  await expect.poll(() => inUse(page)).toBe(COUNTER);
});

test("a window brought back from the drawer puts the view away", async ({ page }) => {
  await run(page, "desk.windows.put-away", { window: COUNTER });
  await expect(page.locator(VIEW)).toBeVisible();
  await run(page, "desk.windows.bring-back", { window: COUNTER });
  await expect(page.locator(VIEW)).toBeHidden();
  await expect(counter(page)).toBeVisible();
});

test("a window of another app focused puts the view away", async ({ page }) => {
  await run(page, "desk.windows.focus", { window: COUNTER });
  await expect(page.locator(VIEW)).toBeHidden();
  await expect.poll(() => inUse(page)).toBe(COUNTER);
});

test("an app turned on leaves the view over its window", async ({ page }) => {
  await change(page, "disabled");
  await expect(counter(page)).toHaveCount(0);
  await change(page, "enabled");
  await expect(counter(page)).toHaveCount(1);
  await expect(
    page.frameLocator(`.desk-surface[data-surface="${COUNTER}"] iframe`).getByRole("button"),
  ).toBeAttached();
  await expect(page.locator(VIEW)).toBeVisible();
});

// A start opens what was open (ADR 0456), on the shell fixture with its store kept in the browser's
// (?persist=1), so a load is one more start: the first opens no app's window, the next ones those
// that were open, at their places. A window closed after it was moved stays closed, though the
// layout still places it, and so does an app that came since. Switching to a profile that places
// no window opens what was open in it.
import { expect, type Page, test } from "@playwright/test";
import { DESK, openApps, openShell } from "./shell-helpers";

test.use({ viewport: DESK });

const COUNTER = "test.counter";
const HELLO = "example.hello-ui";
const LIST = "endue.sidebar";
const STATUS = "endue.toolbar";
const QUERY = "?testApps=1&edges=1&persist=1&lang=en";
const window_ = (page: Page, id: string) => page.locator(`section.surface[data-surface="${id}"]`);

const run = (page: Page, id: string, args?: Record<string, unknown>) =>
  page.evaluate(({ id, args }) => window.__shell.desk.runtime.commands.run(id, args), { id, args });

/** The apps with a window, as Eris is told them; the overlays are not windows. */
const open = async (page: Page) => {
  const { apps } = (await run(page, "desk.apps.list", { state: "open" })) as {
    apps: { id: string }[];
  };
  const windows = [COUNTER, HELLO, LIST, STATUS, "test.many-1"];
  return apps.map((app) => app.id).filter((id) => windows.includes(id));
};

/** One more start, once the session was saved (250 ms after a change). */
async function restart(page: Page, query = QUERY): Promise<void> {
  await page.waitForTimeout(500);
  await openShell(page, query);
  await page.evaluate(() => window.__shell.desk.runtime.apps?.ready);
}

test.beforeEach(async ({ page }) => {
  await openShell(page, QUERY);
  await page.evaluate(() => localStorage.clear());
  await openShell(page, QUERY);
  await page.evaluate(() => window.__shell.desk.runtime.apps?.ready);
});

test("a first start opens no app's window, and a command opens one", async ({ page }) => {
  expect(await open(page)).toEqual([]);
  await expect(page.locator("section.surface")).toHaveCount(0);
  await run(page, "desk.apps.open", { app: COUNTER });
  await expect(window_(page, COUNTER)).toBeVisible();
  expect(await open(page)).toEqual([COUNTER]);
});

test("the next start opens the windows that were open, at their places, and no other", async ({
  page,
}) => {
  await openApps(page, COUNTER, HELLO);
  await page.evaluate(
    ([counter, hello]) => {
      const { wm } = window.__shell;
      return Promise.all([
        wm.place(counter, { x: 300, y: 200, w: 500, h: 320 }),
        wm.place(hello, { x: 700, y: 420, w: 400, h: 300 }),
      ]);
    },
    [COUNTER, HELLO] as const,
  );
  await expect(window_(page, COUNTER)).toHaveCSS("left", "300px");
  await window_(page, HELLO).locator('.tool[aria-label="Close"]').click();
  await expect(window_(page, HELLO)).toHaveCount(0);

  // test.many-1 was installed since.
  await restart(page, `${QUERY}&many=1`);
  await expect(window_(page, COUNTER)).toHaveCSS("left", "300px");
  await expect(window_(page, COUNTER)).toHaveCSS("top", "200px");
  await expect(window_(page, COUNTER)).toHaveCSS("width", "500px");
  expect(await open(page)).toEqual([COUNTER]);

  // Nor does it come as its desktop does.
  await run(page, "desk.shell.desktop-2");
  await run(page, "desk.shell.desktop-1");
  await expect(window_(page, COUNTER)).toBeVisible();
  expect(await open(page)).toEqual([COUNTER]);

  // With none open the next start opens none; one opened again comes back.
  await window_(page, COUNTER).locator('.tool[aria-label="Close"]').click();
  await expect(window_(page, COUNTER)).toHaveCount(0);
  await run(page, "desk.apps.open", { app: HELLO });
  await expect(window_(page, HELLO)).toBeVisible();
  await restart(page);
  await expect(window_(page, HELLO)).toBeVisible();
  expect(await open(page)).toEqual([HELLO]);
});

test("a profile that places no window opens what was open in it", async ({ page }) => {
  // The fixture's desk starts on Morning, which turns the Apps list and Status off.
  await run(page, "desk.profiles.switch", { id: "default" });
  expect(await open(page)).toEqual([]);
  await openApps(page, STATUS, COUNTER);
  await expect(window_(page, STATUS)).toBeVisible();

  await run(page, "desk.profiles.switch", { id: "morning" });
  await expect(window_(page, STATUS)).toHaveCount(0);
  await run(page, "desk.profiles.switch", { id: "default" });
  await expect(window_(page, STATUS)).toBeVisible();
  expect((await open(page)).sort()).toEqual([STATUS, COUNTER].sort());

  // The session keeps it.
  await run(page, "desk.profiles.switch", { id: "morning" });
  await expect(window_(page, STATUS)).toHaveCount(0);
  await restart(page);
  await expect(window_(page, STATUS)).toHaveCount(0);
  await run(page, "desk.profiles.switch", { id: "default" });
  await expect(window_(page, STATUS)).toBeVisible();
  await expect(window_(page, LIST)).toHaveCount(0);
});

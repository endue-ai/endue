import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell, step } from "./shell-helpers";

// Each thing in one place on the desk's edges (ADR 0816), on the real desk: the bell, Eris's task
// button, the work map on the agent bar, the run chips and the launcher at the bottom left step aside;
// the rail's work tile holds the work and opens her task panel, the shortcut bar opens an app, and
// the desktops are the top right's. Every way there brings them all back.
test.use({ viewport: DESK });

async function open(page: Page, edges: "one" | "all", lang = "en") {
  const init = encodeURIComponent(JSON.stringify({ "desk.shell.edges": edges }));
  await openShell(page, `?lang=${lang}&init=${init}`);
  await step(page, 100);
}

const GONE = [
  ".desk-notify-bell",
  ".task-dock-button",
  ".sidebar .bar-map",
  ".running .run-chip",
  ".account-bar .launcher-button",
];

test("each thing keeps one place, and every way there brings the others back", async ({ page }) => {
  await open(page, "one");
  for (const gone of GONE) await expect(page.locator(gone).first()).toBeHidden();
  await expect(page.locator(".rail [data-rail='notify']")).toBeVisible();
  await expect(page.locator(".rail [data-rail='progress']")).toBeVisible();
  await expect(page.locator(".map-strip-name")).toBeHidden();
  await expect(page.locator(".desktops")).toBeVisible();

  await page.evaluate(() => window.__shell.desk.runtime.settings.set("desk.shell.edges", "all"));
  for (const back of GONE) await expect(page.locator(back).first()).toBeVisible();
  await expect(page.locator(".map-strip-name")).toBeVisible();
  await expect(page.locator(".shortcuts-apps")).toHaveCount(0);
});

test("the work tile holds the work and opens Eris's task panel", async ({ page }) => {
  await open(page, "one");
  const tile = page.locator(".rail [data-rail='progress']");
  await tile.click();
  const card = page.locator(".rail-popover[data-popover='progress']");
  await expect(card).toBeVisible();
  await expect(card.locator(".rail-work-row").first()).toBeVisible();
  await card.locator("[data-key='rail-her-tasks']").click();
  await expect(page.locator(".task-panel")).toBeVisible();
});

test("the shortcut bar opens an app when the launcher is there", async ({ page }) => {
  await open(page, "one");
  const launcher = await page.evaluate(() =>
    window.__shell.desk.runtime.commands.has("endue.launcher.open"),
  );
  await expect(page.locator(".shortcuts-apps")).toHaveCount(launcher ? 1 : 0);
});

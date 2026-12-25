import { expect, test } from "@playwright/test";

// endue.database (database.html, six saved connections) opened by a file: the desk asks for the file as
// soon as the app's page says hello, before the app has read its connections.
const SURFACE = '[data-surface="endue.database"]';

test("a SQLite file opened while the app is closed joins the saved connections", async ({
  page,
}, info) => {
  await page.goto("/database.html");
  await page.waitForFunction(() => window.__desk !== undefined);
  await page.evaluate(() => window.__desk.runtime.apps?.ready);
  const frame = page.locator(`${SURFACE} iframe`).contentFrame();
  const connections = frame.locator("#tree [role=treeitem][aria-level='1']");
  await expect(connections).toHaveCount(6);
  // What closing its window does.
  await page.evaluate(() => window.__desk.runtime.apps?.unmount("endue.database"));
  await expect(page.locator(SURFACE)).toHaveCount(0);

  await page.evaluate(() =>
    window.__desk.runtime.commands.run("desk.files.open", { path: "~/data/shop.sqlite" }),
  );
  await expect(connections.filter({ hasText: "shop.sqlite" })).toHaveCount(1);
  await page.locator(SURFACE).screenshot({ path: info.outputPath("opened.png") });
  await expect(connections).toHaveCount(7);
  await expect(connections.first()).toContainText("fixture");
});

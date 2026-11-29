import { expect, type FrameLocator, type Page, test } from "@playwright/test";

async function open(page: Page, query = ""): Promise<FrameLocator> {
  await page.goto(`/edges.html${query}`);
  await page.waitForFunction(() => window.__desk !== undefined);
  await page.evaluate(() => window.__desk.runtime.plugins?.ready);
  return page.frameLocator('[data-surface="endue.toolbar"] iframe');
}

test("the drawers open from the keyboard, one at a time", async ({ page }) => {
  const bar = await open(page);
  const plugins = bar.getByRole("button", { name: /^Apps/ });
  const access = bar.getByRole("button", { name: /^Access/ });
  await expect(plugins).toContainText("6 on");
  // Dock, Eris, the sidebar and the toolbar ask for four kinds: plugin:manage, brain:converse,
  // cmd:invoke (Eris) and fs:read (the drawer lists every kind a plugin requests, #423).
  await expect(access).toContainText("4 permissions");
  await expect(plugins).toHaveAttribute("aria-expanded", "false");

  await plugins.focus();
  await plugins.press("Enter");
  await expect(plugins).toHaveAttribute("aria-expanded", "true");
  await expect(bar.getByRole("region", { name: /^Apps/ })).toContainText("Every app is on.");

  await access.press("Space");
  await expect(access).toHaveAttribute("aria-expanded", "true");
  await expect(plugins).toHaveAttribute("aria-expanded", "false");
  const region = bar.getByRole("region", { name: /^Access/ });
  await expect(region).toContainText("Talk to the brain");
  await expect(region).toContainText("Run commands");
  await expect(region).toContainText("Read files");
  await expect(region).toContainText("Eris (${home}/**)");
  await expect(region).toContainText("Manage apps");
  await expect(region).toContainText("Dock, Apps, Status");

  await access.press("Enter");
  await expect(access).toHaveAttribute("aria-expanded", "false");
  await expect(bar.getByRole("region")).toHaveCount(0);
});

test("a plugin that fails shows up in the Plugins drawer with a warning", async ({ page }) => {
  const bar = await open(page);
  const plugins = bar.getByRole("button", { name: /^Apps/ });
  await expect(plugins).not.toHaveClass(/warning/);
  await page.evaluate(() => {
    const counter = window.__deskPlugins.find((p) => p.id === "test.counter");
    if (counter) Object.assign(counter, { status: "failed", error: "entry is missing" });
    window.__desk.stub.emit({
      event: "plugin.changed",
      data: { plugin: "test.counter", change: "updated", revision: 2 },
    });
  });
  await expect(plugins).toContainText("5 on · 1 failed");
  await expect(plugins).toHaveClass(/warning/);
  await plugins.click();
  const region = bar.getByRole("region", { name: /^Apps/ });
  await expect(region.getByRole("listitem")).toHaveCount(1);
  await expect(region.getByRole("listitem")).toContainText("Counter");
  await expect(region.getByRole("listitem")).toContainText("entry is missing");
});

test("the open drawer survives a reload of the toolbar", async ({ page }) => {
  const bar = await open(page);
  // The open drawer goes to the desk as the toolbar's state (desk:state), a message from the frame's
  // own process on Chromium: the update reloads the frame once the desk has it, as one a person makes
  // later would. Sent at once, it navigated the frame first and the state came with no source the
  // desk could tell (frames.spec.ts has the same).
  await page.evaluate(() =>
    window.addEventListener("message", (event) => {
      if (event.data?.type === "desk:state")
        document.body.dataset.kept = JSON.stringify(event.data.state);
    }),
  );
  await bar.getByRole("button", { name: /^Access/ }).click();
  await expect(page.locator("body")).toHaveAttribute("data-kept", '{"open":"access"}');
  await page.evaluate(() =>
    window.__desk.stub.emit({
      event: "plugin.changed",
      data: { plugin: "endue.toolbar", change: "updated", revision: 2 },
    }),
  );
  await expect(page.locator('[data-surface="endue.toolbar"] iframe')).toHaveAttribute(
    "src",
    /v=2$/,
  );
  await expect(bar.getByRole("button", { name: /^Access/ })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
});

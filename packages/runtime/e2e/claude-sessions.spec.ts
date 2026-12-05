import { expect, test } from "@playwright/test";
import { DESK, openShell } from "./shell-helpers";

test.use({ viewport: DESK });

test("Claude session groups work in a narrow window and the layout survives a reload", async ({
  page,
}) => {
  const url = "?lang=en&local-agents=1&persist=1";
  const view = page.locator('[data-local-view="claude"]');
  const group = view.getByRole("button", { name: "work/atlas", exact: true });
  await openShell(page, url);
  await page.locator('[data-local-agent="claude"]').click();
  await expect(group).toHaveAttribute("aria-expanded", "true");
  await group.focus();
  await page.keyboard.press("Enter");
  await expect(group).toBeFocused();
  await expect(group).toHaveAttribute("aria-expanded", "false");
  await expect(view.getByRole("button", { name: /Fix the flaky upload test/ })).toHaveCount(0);

  await view.evaluate((el) => {
    el.style.maxWidth = "360px";
  });
  await view.getByRole("button", { name: "Organize sessions" }).click();
  await expect.poll(() => view.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const scheme = page.locator("html");
  await expect(scheme).toHaveAttribute("data-scheme", "dark");
  await page.evaluate(() => {
    const { settings } = window.__shell.desk.runtime;
    settings.set("desk.theme.scheme", "light");
    settings.set("desk.theme.contrast", "high");
    settings.set("desk.theme.motion", "reduce");
  });
  await expect(scheme).toHaveAttribute("data-scheme", "light");
  await expect(scheme).toHaveAttribute("data-contrast", "high");
  await expect(scheme).toHaveAttribute("data-motion", "reduce");
  await view.getByLabel("Group by").selectOption("none");
  await view.getByLabel("Sort by").selectOption("title");
  await view.getByLabel("Order", { exact: true }).selectOption("asc");
  await expect(view.locator(".local-session-title").first()).toHaveText(
    "Add dark mode to the settings page",
  );
  await page.evaluate(() => window.__shell.desk.runtime.preferences.settled());

  await openShell(page, url);
  if (!(await view.isVisible())) await page.locator('[data-local-agent="claude"]').click();
  await expect(group).toHaveCount(0);
  await expect(view.locator(".local-session-title").first()).toHaveText(
    "Add dark mode to the settings page",
  );
});

import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell, step } from "./shell-helpers";

// Five places stay on the desk's edges and Eris holds the rest (ADR 0841), on the real desk with
// no value for the setting: the rail, her task button, the run chips, the profile chip and the bell
// step aside; her seat at the top centre says how the work stands and opens her tasks under it;
// the person's menu holds the notifications and the profiles. The older ways come back with one
// choice.
test.use({ viewport: DESK });

async function open(page: Page, query = "") {
  await openShell(page, `?lang=en&reduced=1&shellEdges=default${query}`);
  await step(page, 100);
}

const ASIDE = [
  ".rail",
  ".task-dock-button",
  ".running .run-chip",
  ".modes-row",
  ".desk-notify-bell",
];
const STAY = [
  ".shortcuts",
  ".sidebar",
  ".account-bar .launcher-button",
  ".account-bar [data-key='account-profile']",
  ".bottom .composer",
  ".map-strip",
  ".desktops",
];

const box = async (page: Page, selector: string) => {
  const found = await page.locator(selector).first().boundingBox();
  if (!found) throw new Error(`${selector} has no box`);
  return found;
};

test("a desk with no value keeps five places, and her seat rests at the top centre", async ({
  page,
}) => {
  await open(page);
  expect(
    await page.evaluate(() => window.__shell.desk.runtime.settings.get("desk.shell.edges")),
  ).toBe("eris");
  await expect(page.locator("#desk.shell")).toHaveAttribute("data-edges", "eris");
  for (const gone of ASIDE) await expect(page.locator(gone).first()).toBeHidden();
  for (const here of STAY) await expect(page.locator(here).first()).toBeVisible();

  const seat = page.locator(".eris-seat");
  await expect(seat).toBeVisible();
  await expect(seat.locator(".eris-seat-line")).toHaveText("Eris is resting");
  const [at, desktops] = [await box(page, ".eris-seat"), await box(page, ".desktops")];
  // Centred, level with the desktops, and clear of them.
  expect(Math.abs(at.x + at.width / 2 - DESK.width / 2)).toBeLessThanOrEqual(1);
  expect(Math.abs(at.y + at.height / 2 - (desktops.y + desktops.height / 2))).toBeLessThanOrEqual(
    2,
  );
  expect(at.x + at.width).toBeLessThan(desktops.x);
});

test("a press on her seat drops her tasks under it, and Escape gives the seat the keys back", async ({
  page,
}) => {
  await open(page);
  const button = page.locator(".eris-seat-button");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await button.click();
  await step(page, 400);
  const panel = page.locator(".task-panel");
  await expect(panel).toBeVisible();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  const [seat, tasks] = [await box(page, ".eris-seat"), await box(page, ".task-panel")];
  expect(tasks.y).toBeGreaterThanOrEqual(seat.y + seat.height);
  expect(Math.abs(tasks.x + tasks.width / 2 - DESK.width / 2)).toBeLessThanOrEqual(1);
  expect(tasks.y + tasks.height).toBeLessThanOrEqual(DESK.height);

  await panel.locator("button").first().focus();
  await page.keyboard.press("Escape");
  await step(page, 400);
  await expect(panel).toBeHidden();
  await expect(button).toBeFocused();
});

test("her seat says who works and how much has ended, in the island's words", async ({ page }) => {
  await open(page, "&endue=signed-in&holdHelpers=1");
  await page.evaluate(async () => {
    const { desk, bridge } = window.__shell;
    const [agent] = (await bridge.studio?.agents()) ?? [];
    if (!agent) throw new Error("missing registered agent");
    await desk.runtime.commands.run(
      "desk.eris.delegate",
      {
        tasks: [
          { source: "endue", agent: agent.id, task: "First outline" },
          { source: "endue", agent: agent.id, task: "Second outline" },
        ],
      },
      "agent:eris",
    );
  });
  const seat = page.locator(".eris-seat");
  await expect(seat.locator(".eris-seat-line")).toContainText("at work");
  await expect(seat.locator(".eris-seat-note")).toHaveText("0 of 2 done");
  await expect(seat).toHaveAttribute("data-ring", "working");
  await page.evaluate(() => window.dispatchEvent(new Event("finish-helper")));
  await expect(seat.locator(".eris-seat-line")).toHaveText("Eris is resting");
  await expect(seat.locator(".eris-seat-note")).toHaveCount(0);
});

test("the person's menu holds the notifications and the profiles", async ({ page }) => {
  await open(page);
  await page.locator(".account-bar [data-key='account-profile']").click();
  const menu = page.locator(".account-menu");
  await expect(menu).toBeVisible();
  await expect(menu.locator("[data-key='account-notifications']")).toBeVisible();
  const profile = menu.locator("[data-key='account-profile-menu']");
  await expect(profile).toBeVisible();
  await profile.click();
  // The profile menu opens where the person's menu was, at the bottom left, inside the app.
  const profiles = page.locator(".mode-menu");
  await expect(profiles).toBeVisible();
  const at = await box(page, ".mode-menu");
  expect(at.x).toBeGreaterThanOrEqual(0);
  expect(at.y + at.height).toBeLessThanOrEqual(DESK.height);
  expect(at.y).toBeGreaterThan(DESK.height / 2);
  await page.keyboard.press("Escape");
  await expect(profiles).toBeHidden();
});

test("each thing in one place and every way there come back with one choice", async ({ page }) => {
  await open(page);
  const set = (value: string) =>
    page.evaluate(
      (edges) => window.__shell.desk.runtime.settings.set("desk.shell.edges", edges),
      value,
    );
  await set("one");
  await expect(page.locator(".eris-seat")).toBeHidden();
  await expect(page.locator(".rail [data-rail='notify']")).toBeVisible();
  await expect(page.locator(".modes-row")).toBeVisible();
  await set("all");
  await expect(page.locator(".eris-seat")).toBeHidden();
  for (const back of ASIDE) await expect(page.locator(back).first()).toBeVisible();
  await set("eris");
  await expect(page.locator(".eris-seat")).toBeVisible();
  for (const gone of ASIDE) await expect(page.locator(gone).first()).toBeHidden();
});

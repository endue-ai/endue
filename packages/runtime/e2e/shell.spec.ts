import { expect, test } from "@playwright/test";
import { DESK, openShell, primaryFills, putAway, step } from "./shell-helpers";
import { shellTree } from "./shell-tree";

// The rail's clock reads the fixture's wall clock in one zone on every machine (ADR 0710).
test.use({ viewport: DESK, timezoneId: "UTC" });

test.describe("the desk shell", () => {
  test.beforeEach(async ({ page }) => {
    await openShell(page);
  });

  test("every edge part is there and the centre is empty", async ({ page }) => {
    await step(page, 1000);
    for (const selector of [
      ".modes",
      ".desktops",
      ".sidebar",
      ".rail",
      ".map-strip",
      ".drawer",
      ".composer",
      ".running",
    ]) {
      await expect(page.locator(selector)).toBeVisible();
    }
    // Eris rests in the talk line, its small orb hers, until she has something to do (ADR 0254).
    await expect(page.locator(".eris")).toBeHidden();
    await expect(page.locator(".talk-launch .talk-orb")).toBeVisible();
    // The clock, the sample's work in progress, the notifications and listening; no sound or
    // battery without the computer's state (ADR 0710).
    await expect(page.locator(".rail-tile")).toHaveCount(4);
    await expect(page.locator(".rail-button")).toHaveCount(5);
    await expect(page.locator(".surface")).toHaveCount(0);
    expect(await primaryFills(page)).toBeLessThanOrEqual(1);
    expect(await shellTree(page)).toMatchSnapshot("default.json");
  });

  test("the profile menu lists the profiles that lay the desk out, and Default", async ({
    page,
  }) => {
    // Nothing unfolds on hover: one chip, the profile in force.
    await page.hover(".mode-chip.is-current");
    await step(page, 400);
    await expect(page.locator(".modes .mode-chip")).toHaveCount(1);
    await expect(page.locator(".mode-menu")).toHaveCount(0);
    await page.click(".mode-chip.is-current");
    await expect(page.locator(".mode-chip.is-current")).toHaveAttribute("aria-expanded", "true");
    // Deep work, Review, Studio, Night and Default, the way home.
    await expect(page.locator('.mode-menu [data-key^="menu-switch-"]')).toHaveCount(5);
    await expect(page.locator('.mode-menu [data-mode="studio"] .mode-copied')).toHaveText("jin");
    expect(await shellTree(page, ".modes")).toMatchSnapshot("modes-open.json");
    await page.keyboard.press("Escape");
    await expect(page.locator(".mode-menu")).toHaveCount(0);
    await expect(page.locator(".mode-chip.is-current")).toBeFocused();
  });

  test("New profile saves the desk as it is, asking only for a name", async ({ page }) => {
    const create = async () => {
      await page.click(".mode-chip.is-current");
      await page.click('.mode-menu [data-key="menu-new"]');
    };
    await create();
    const dialog = page.getByRole("dialog", { name: "지금 이대로 저장" });
    await expect(dialog.locator("input")).toHaveCount(1);
    await expect(dialog.locator("input")).toBeFocused();
    expect(await primaryFills(page)).toBe(1);
    await page.keyboard.type("Quiet");
    await page.keyboard.press("Enter");
    await expect(page.locator(".mode-chip.is-current")).toHaveAttribute("data-mode", "quiet");
    // A name desk.profiles already has gets a number.
    await create();
    await page.keyboard.type("Focus");
    await page.keyboard.press("Enter");
    await expect(page.locator(".mode-chip.is-current")).toHaveAttribute("data-mode", "focus-2");
  });

  test("a changed layout shows the dot and offers save, new profile, revert", async ({ page }) => {
    await page.click('[data-desktop="2"]');
    // The window manager moves it (desk-wm on the compositor, ADR 0153): the runtime takes it.
    const dragBy = (dx: number) =>
      page.evaluate((by) => window.__shell.wm.move("calendar", by), dx);
    await dragBy(100);
    const dot = page.locator(".mode-chip.is-current .mode-dirty");
    await expect(dot).toBeVisible();
    await page.click(".mode-chip.is-current");
    await expect(
      page.locator('.mode-menu [role="menuitem"]:not([data-key^="menu-switch-"])'),
    ).toHaveText(["새 프로필", "이 프로필에 저장", "되돌리기", "이름 바꾸기…"]);
    await page.getByRole("menuitem", { name: "되돌리기", exact: true }).click();
    await expect(dot).toHaveCount(0);
    await expect(page.locator('[data-surface="calendar"]')).toHaveCSS("left", "120px");
    await dragBy(100);
    await page.click(".mode-chip.is-current");
    await page.getByRole("menuitem", { name: "이 프로필에 저장" }).click();
    await expect(dot).toHaveCount(0);
    await expect(page.locator('[data-surface="calendar"]')).toHaveCSS("left", "220px");
    await dragBy(40);
    await page.click(".mode-chip.is-current");
    await page.locator('.mode-menu [data-key="menu-new"]').click();
    await expect(page.getByRole("dialog", { name: "지금 이대로 저장" })).toBeVisible();
  });

  test("switching profiles, the one left takes its windows with it, not to the drawer", async ({
    page,
  }) => {
    await page.click('[data-desktop="2"]');
    await page.click(".mode-chip.is-current");
    await page.click('.mode-menu [data-mode="deep-work"]');
    await expect(page.locator(".mode-chip.is-current")).toHaveAttribute("data-mode", "deep-work");
    // Morning lays them out again when it is back (#158): the drawer keeps its three items.
    await expect(page.locator(".surface")).toHaveCount(0);
    await expect(page.locator(".drawer-button .badge")).toHaveText("3");
  });

  test("switching back takes the surfaces the profile places out of the drawer", async ({
    page,
  }) => {
    await page.click('[data-desktop="2"]');
    for (const mode of ["deep-work", "morning"]) {
      await page.click(".mode-chip.is-current");
      await page.click(`.mode-menu [data-mode="${mode}"]`);
      await expect(page.locator(".mode-chip.is-current")).toHaveAttribute("data-mode", mode);
    }
    await expect(page.locator(".surface")).toHaveCount(2);
    await expect(page.locator(".drawer-button .badge")).toHaveText("3");
  });

  test("desktops switch by click and by ⌃1–⌃4, and show which are empty", async ({ page }) => {
    await expect(page.locator('[data-desktop="1"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-desktop="2"] .mini-dot.is-on')).toHaveCount(2);
    await expect(page.locator('[data-desktop="4"] .mini-dot.is-on')).toHaveCount(0);
    await page.click('[data-desktop="2"]');
    await expect(page.locator(".surface")).toHaveCount(2);
    await page.keyboard.press("Control+3");
    await expect(page.locator('[data-desktop="3"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".surface")).toHaveCount(1);
    await page.keyboard.press("Control+1");
    await expect(page.locator(".surface")).toHaveCount(0);
  });

  test("the rail shows a tooltip on hover and a card on click; Esc closes it", async ({ page }) => {
    const clock = page.locator('[data-rail="clock"]');
    await expect(clock.locator(".rail-value")).toHaveText("09:00");
    await clock.hover();
    await expect(page.getByRole("tooltip")).toHaveText("09:00 · 2026년 10월 28일 수요일");
    await expect(clock).toHaveAttribute("aria-label", "09:00 · 2026년 10월 28일 수요일");
    await clock.click();
    const card = page.locator('.rail-popover[data-popover="clock"]');
    await expect(card).toBeVisible();
    await expect(card.locator(".pop-title").first()).toHaveText("09:00 · 2026년 10월 28일 수요일");
    await expect(card.getByRole("button", { name: "5분", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".rail-popover")).toHaveCount(0);
    // Listening is a switch, not a card: the sample desk listens, and a press stops it.
    const listen = page.locator('[data-rail="listen"]');
    await expect(listen).toHaveAttribute("data-tone", "star");
    await listen.click();
    await expect(listen).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator(".rail-popover")).toHaveCount(0);
  });

  // The rail is centred by a transform its offsetTop does not see: the first button's tooltip
  // stood beside the fourth.
  test("the rail's tooltip stands beside the button it names", async ({ page }) => {
    for (const id of ["clock", "notify", "listen"]) {
      const button = page.locator(`[data-rail="${id}"]`);
      await button.hover();
      const tip = page.getByRole("tooltip");
      await expect(tip).toHaveText((await button.getAttribute("aria-label")) ?? "");
      const b = await button.boundingBox();
      const t = await tip.boundingBox();
      if (!b || !t) throw new Error(`no box for ${id}`);
      expect(Math.abs(t.y + t.height / 2 - (b.y + b.height / 2))).toBeLessThanOrEqual(1);
      expect(t.x + t.width).toBeLessThanOrEqual(b.x);
    }
  });

  test("the drawer opens upwards and raises an item onto the desk", async ({ page }) => {
    await page.click(".drawer-button");
    const panel = page.getByRole("dialog", { name: "서랍" });
    await expect(panel.locator(".drawer-item")).toHaveCount(3);
    // From the strip under the canvas map: above it, its right edge on the strip's, inside the app.
    const strip = await page.locator(".map-strip").boundingBox();
    const box = await panel.boundingBox();
    if (!strip || !box) throw new Error("no box for the strip or the panel");
    expect(box.y + box.height).toBeLessThanOrEqual(strip.y);
    expect(box.x + box.width).toBe(strip.x + strip.width);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    await panel.locator('[data-item="recent-weather"] button').click();
    await expect(page.locator('[data-surface="recent:recent-weather"]')).toBeVisible();
    await expect(page.locator('[data-surface="recent:recent-weather"] .eris-badge')).toHaveText(
      "Eris가 만듦",
    );
    await expect(page.locator(".drawer-button .badge")).toHaveText("2");
  });

  test("typing opens the line, commands run with Enter, a message fades and its trail flies", async ({
    page,
  }) => {
    await expect(page.locator(".composer-field")).toHaveCSS("height", "1px");
    await page.keyboard.type("calendar");
    await step(page, 220);
    await expect(page.locator(".composer-field")).toHaveCSS("height", "40px");
    await expect(page.locator(".composer-input")).toHaveValue("calendar");
    // The first row is what Enter does, and says so on itself (ADR 0732).
    const first = page.getByRole("option").first();
    await expect(first.locator(".composer-label")).toHaveText("열기 · 캘린더");
    await expect(first.locator(".composer-does")).toHaveText("↵실행");
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-surface="calendar"]')).toBeVisible();
    await page.keyboard.type("night");
    await page.keyboard.press("Enter");
    await expect(page.locator(".mode-chip.is-current")).toHaveAttribute("data-mode", "night");
    await page.keyboard.type("hello there");
    // A plain line offers nothing to choose: no list above the field, and Enter sends it.
    await expect(page.getByRole("option")).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(page.locator(".absorb")).toHaveText("hello there");
    // It fades where it stands (200 ms) while its trail flies into her (ADR 0408).
    await step(page, 100);
    const mid = await page
      .locator(".absorb")
      .evaluate((el) => Number(getComputedStyle(el).opacity));
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    await step(page, 1320);
    await expect(page.locator(".absorb")).toHaveCount(0);
    // In her, she reads it (0.48 s) and then answers (ADR 0275).
    await step(page, 500);
    await step(page, 500);
    await expect(page.locator(".soul-live")).toHaveText(
      'I\'ll look into "hello there" and tell you.',
    );
    await page.keyboard.type("x");
    await page.keyboard.press("Escape");
    await step(page, 220);
    await expect(page.locator(".composer-field")).toHaveCSS("height", "1px");
  });

  test("open, the talk line is one row and a plain line lists nothing above it", async ({
    page,
  }) => {
    await page.click(".talk-launch");
    await page.keyboard.type("hello there");
    await step(page, 400);
    const box = async (selector: string) => {
      const b = await page.locator(selector).boundingBox();
      if (!b) throw new Error(`${selector} is not drawn`);
      return b;
    };
    const [pill, field] = await Promise.all([box(".talk-pill"), box(".composer-input")]);
    // The field is the capsule's one row, under its edge alone (ADR 0729).
    expect(Math.round(pill.height)).toBe(48);
    expect(field.y - pill.y).toBeLessThan(8);
    expect(pill.y + pill.height - (field.y + field.height)).toBeLessThan(8);
    await expect(page.locator(".composer-list")).toBeHidden();
    await expect(page.getByRole("option")).toHaveCount(0);
  });

  // Dragging and resizing are desk-wm's (e2e/specs/windows-apps.spec.ts, ADR 0153): the page lays
  // a window out where the window manager publishes it.
  test("surfaces are laid out where the window manager moves and resizes them, and go into the drawer", async ({
    page,
  }) => {
    await page.click('[data-desktop="2"]');
    const calendar = page.locator('[data-surface="calendar"]');
    await expect(calendar).toHaveCSS("left", "120px");
    await page.evaluate(() => window.__shell.wm.move("calendar", 50, 40));
    await expect(calendar).toHaveCSS("left", "170px");
    await expect(calendar).toHaveCSS("top", "280px");
    await page.evaluate(() =>
      window.__shell.wm.place("calendar", { x: 170, y: 280, w: 600, h: 420 }),
    );
    await expect(calendar).toHaveCSS("width", "600px");
    await expect(calendar).toHaveCSS("height", "420px");
    await putAway(page, "calendar");
    await expect(calendar).toHaveCount(0);
    await expect(page.locator(".drawer-button .badge")).toHaveText("4");
  });

  test("working: two surfaces and the work in progress", async ({ page }) => {
    await page.click('[data-desktop="2"]');
    await page.click('[data-rail="progress"]');
    await step(page, 1000);
    expect(await primaryFills(page)).toBeLessThanOrEqual(1);
    expect(await shellTree(page)).toMatchSnapshot("working.json");
  });

  test("the light theme", async ({ page }) => {
    await page.evaluate(async () => {
      window.__shell.desk.runtime.settings.set("desk.theme.scheme", "light");
      await window.__shell.wm.desktop(2);
    });
    await step(page, 1000);
    await expect(page.locator("html")).toHaveAttribute("data-scheme", "light");
    expect(await primaryFills(page)).toBeLessThanOrEqual(1);
    expect(await shellTree(page)).toMatchSnapshot("light.json");
  });
});

test("Eris drags anywhere on screen and the place is kept in the profile", async ({ page }) => {
  await openShell(page, "?persist=1");
  await page.evaluate(() => localStorage.clear());
  await openShell(page, "?persist=1");
  const eris = page.locator(".eris");
  // At rest she is in the talk line: a heads-up brings her out above it, at (656, 690).
  await page.evaluate(() => window.__shell.desk.eris.setState("heads-up"));
  await step(page, 16);
  await expect(eris).toBeVisible();
  await expect(eris).toHaveCSS("top", "690px");
  await expect.poll(async () => (await eris.boundingBox())?.y).toBe(690);
  const box = await eris.boundingBox();
  if (!box) throw new Error("no Eris");
  await page.mouse.move(box.x + 64, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + 64 - 400, box.y + 60 - 350, { steps: 6 });
  await page.mouse.up();
  await step(page, 16);
  await expect(eris).toHaveCSS("left", "256px");
  await expect(eris).toHaveCSS("top", "340px");
  await expect(page.locator(".mode-chip.is-current .mode-dirty")).toBeVisible();
  // Placed, she stays there in sight once she is done.
  await page.evaluate(() => window.__shell.desk.eris.setState("idle"));
  await step(page, 3000);
  await expect(eris).toBeVisible();
  await expect(eris).toHaveCSS("top", "340px");
  await page.mouse.move(box.x + 64 - 400, box.y + 60 - 350);
  await page.mouse.down();
  await page.mouse.move(-500, 5000, { steps: 4 });
  await page.mouse.up();
  await step(page, 16);
  await expect(eris).toHaveCSS("left", "0px");
  await expect(eris).toHaveCSS("top", `${900 - 138}px`);
  // desk.session saves 250 ms after a change.
  await page.waitForTimeout(400);
  await openShell(page, "?persist=1");
  await step(page, 16);
  await expect(eris).toHaveCSS("top", `${900 - 138}px`);
  await page.evaluate(() => localStorage.clear());
});

test.describe("the profile switcher's way home", () => {
  test.beforeEach(async ({ page }) => {
    await openShell(page);
  });

  test("the Default row is offered while another profile is in force", async ({ page }) => {
    await page.click(".mode-chip.is-current");
    await expect(page.locator('.mode-menu [data-mode="default"]')).toHaveCount(1);
    await page.click('.mode-menu [data-mode="default"]');
    await expect(page.locator(".mode-chip.is-current")).toHaveAttribute("data-mode", "default");
  });
});

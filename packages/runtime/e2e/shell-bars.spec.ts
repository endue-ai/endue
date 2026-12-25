// The desk's floating bars share one shape (#291, #292): the shortcut bar (ADR 0274), the agent bar,
// the account bar and the rail are 52 wide with a 16 radius, a 1px border and no shadow, 16 from
// the app's edge; a button
// in a bar is 36 square with a 10 radius and an avatar 34. The agent bar names an avatar in a
// tooltip of the page's own, beside it, on hover and on keyboard focus; the rail stands in three
// groups, and its Listen button is filled while the desk listens. The agent bar has no Show names
// and does not unfold (ADR 0555).
import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell } from "./shell-helpers";

test.use({ viewport: DESK });

const MIRA = "ag_01JBZ8Q4MR0000000000000001";

/** A colour token as the engine computes it. */
const colourOf = (page: Page, token: string) =>
  page.evaluate((name) => {
    const probe = document.createElement("span");
    probe.style.backgroundColor = `var(${name})`;
    document.body.append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  }, token);

/** Each element `selector` finds in the desk: its size and corner radius. */
const sizes = (page: Page, selector: string) =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll<HTMLElement>(`#desk ${sel}`)].map((el) => {
        const r = el.getBoundingClientRect();
        return {
          name: el.getAttribute("aria-label") ?? el.className,
          size: [r.width, r.height],
          radius: getComputedStyle(el).borderTopLeftRadius,
        };
      }),
    selector,
  );

/** Two agent programs found on this computer, so the agent bar holds all three of its groups. */
const findLocalAgents = (page: Page) =>
  page.evaluate(() => {
    const found = { vendor: "", sessions: 0, archived: 0, imported: 0, running: 0 };
    window.__shell.desk.store.set({
      localAgents: [
        { ...found, id: "claude", name: "Claude Code" },
        { ...found, id: "codex", name: "Codex" },
      ],
    });
  });

test.beforeEach(async ({ page }) => {
  await openShell(page);
});

test("the shortcut bar, the agent bar, the account bar and the rail have one shape", async ({
  page,
}, info) => {
  await findLocalAgents(page);
  const shapes = await page.evaluate(() =>
    [".sidebar", ".account-bar", ".rail", ".shortcuts"].map((selector) => {
      const el = document.querySelector<HTMLElement>(`#desk ${selector}`);
      if (!el) throw new Error(`no ${selector}`);
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        selector,
        left: r.left,
        right: window.innerWidth - r.right,
        bottom: window.innerHeight - r.bottom,
        shape: [r.width, style.borderRadius, style.borderWidth, style.borderStyle, style.boxShadow],
      };
    }),
  );
  for (const bar of shapes)
    expect(bar.shape, bar.selector).toEqual([52, "16px", "1px", "solid", "none"]);
  const [agents, account, rail, shortcuts] = shapes;
  expect(agents?.left).toBe(16);
  expect(account?.left).toBe(16);
  expect(account?.bottom).toBe(16);
  expect(rail?.right).toBe(16);
  expect(shortcuts?.left).toBe(16);

  // A button is 36 square with a 10 radius: the shortcut bar's Search and "+", the account bar's
  // launcher, the rail's Arrange and the agent bar's work map (ADR 0969), New agent and New space.
  const avatars = ".avatar, .space, .account-profile";
  const buttons = await sizes(page, `.float-bar button:not(${avatars}, .rail-tile)`);
  expect(buttons).toHaveLength(7);
  for (const button of buttons)
    expect([button.size, button.radius], button.name).toEqual([[36, 36], "10px"]);
  // A rail tile is 8 larger, as round (ADR 0710): the clock, the sample's work in progress, the
  // notifications and listening here.
  const tiles = await sizes(page, ".rail .rail-tile");
  expect(tiles).toHaveLength(4);
  for (const tile of tiles) expect([tile.size, tile.radius], tile.name).toEqual([[44, 44], "10px"]);

  // An avatar is 34: round for an agent and the person, a 10 radius for a space or a program.
  const faces = await sizes(page, `.float-bar :is(${avatars})`);
  expect(faces).toHaveLength(8);
  for (const face of faces) expect(face.size, face.name).toEqual([34, 34]);
  const radii = async (selector: string) =>
    (await sizes(page, selector)).map((face) => Number.parseFloat(face.radius));
  for (const radius of await radii(".sidebar [data-agent], .account-profile"))
    expect(radius).toBeGreaterThanOrEqual(17);
  expect(await radii(".sidebar :is(.space, [data-local-agent])")).toEqual([10, 10, 10, 10]);

  // The folded bar as the PR shows it (#1017): the groups, the rules and the icon buttons.
  const shot = info.outputPath("agent-bar-folded.png");
  await page.locator("#desk .sidebar").screenshot({ path: shot });
  await info.attach("The folded agent bar", { path: shot, contentType: "image/png" });

  // New agent ends the agents and New space the spaces: icon buttons with no caption, each named
  // by the bar's tooltip, which says its name (bar-new.ts).
  for (const key of ["agents-new", "spaces-new"]) {
    const control = page.locator(`.sidebar [data-key="${key}"]`);
    await expect(control).toHaveText("");
    await control.focus();
    await expect(page.locator("#agents-tooltip")).toHaveText(
      (await control.getAttribute("aria-label")) ?? "",
    );
  }
  await page.locator(".sidebar [data-key='spaces-new']").blur();

  // No caption under an avatar; a 20 wide rule after the work map (ADR 0969) and between the programs,
  // the agents and the spaces.
  await expect(page.locator(".sidebar .rail-label")).toHaveCount(0);
  const rules = await sizes(page, ".sidebar .bar-divider");
  expect(rules.map((rule) => rule.size)).toEqual([
    [20, 1],
    [20, 1],
    [20, 1],
  ]);
});

test("the agent bar's tooltip stands to the right of the avatar it names", async ({ page }) => {
  const avatar = page.locator(`.sidebar [data-agent="${MIRA}"]`);
  const tip = page.locator("#agents-tooltip");
  await expect(tip).toBeHidden();

  const beside = async () => {
    const bar = await page.locator(".sidebar").boundingBox();
    const a = await avatar.boundingBox();
    const t = await tip.boundingBox();
    if (!bar || !a || !t) throw new Error("no box");
    expect(t.x).toBeGreaterThan(bar.x + bar.width);
    expect(Math.abs(t.y + t.height / 2 - (a.y + a.height / 2))).toBeLessThanOrEqual(1);
  };

  await avatar.hover();
  await expect(tip).toBeVisible();
  await expect(tip).toHaveRole("tooltip");
  // The name as the avatar says it, then what it works on and for how long.
  await expect(tip.locator(".tip-line")).toHaveText([
    "Mira · 일하는 중",
    /^Sort the inbox · \d+:\d\d$/,
  ]);
  await expect(tip).toHaveCSS("pointer-events", "none");
  await beside();
  await expect(avatar).not.toHaveAttribute("title");

  await page.mouse.move(720, 450);
  await expect(tip).toBeHidden();

  await avatar.focus();
  await expect(tip).toBeVisible();
  await beside();
  await page.keyboard.press("Tab");
  await expect(tip.locator(".tip-line")).toHaveText(["Theo"]);
  await avatar.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect(tip).toBeHidden();
});

test("the rail's dividers part three groups, and listening fills its tile", async ({
  page,
}, info) => {
  const order = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("#desk .rail > *")].map((part) => {
      if (!part.matches("span.bar-name")) return part.dataset.rail ?? part.getAttribute("role");
      return {
        word: part.textContent,
        display: getComputedStyle(part).display,
        hidden: part.getAttribute("aria-hidden"),
        tabIndex: part.tabIndex,
        children: part.childElementCount,
      };
    }),
  );
  // The day and the work, then the computer (no sound or battery on this page), then Arrange
  // (ADR 0710).
  expect(order).toEqual([
    "clock",
    "progress",
    "separator",
    "notify",
    "listen",
    "separator",
    "arrange",
    // Arrange's caption follows its button, out of both the layout and the tab order (ADR 0817).
    { word: "정리", display: "none", hidden: "true", tabIndex: -1, children: 0 },
  ]);
  const rules = await sizes(page, ".rail .bar-divider");
  expect(rules.map((rule) => rule.size)).toEqual([
    [20, 1],
    [20, 1],
  ]);

  // The sample desk listens: its tile is on, in Eris's star, and no other is.
  const soft = await colourOf(page, "--desk-primary-soft");
  const star = await colourOf(page, "--desk-star");
  const listen = page.locator('.rail [data-rail="listen"]');
  await expect(listen).toHaveAttribute("aria-pressed", "true");
  await expect(listen).toHaveCSS("background-color", soft);
  await expect(listen.locator(".rail-value")).toHaveCSS("color", star);
  await expect(page.locator(".rail .is-on")).toHaveCount(1);

  await listen.click();
  await expect(listen).toHaveAttribute("aria-pressed", "false");
  await page.mouse.move(720, 450);
  await expect(listen).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.locator(".rail .is-on")).toHaveCount(0);

  // The rail and the clock's card as the PR shows them (ADR 0710).
  const shot = info.outputPath("rail-live-tiles.png");
  await page.locator("#desk .rail").screenshot({ path: shot });
  await info.attach("The rail's live tiles", { path: shot, contentType: "image/png" });
  await page.locator('.rail [data-rail="clock"]').click();
  const card = info.outputPath("rail-clock-card.png");
  await page.locator('.rail-popover[data-popover="clock"]').screenshot({ path: card });
  await info.attach("The clock's card", { path: card, contentType: "image/png" });
});

import { expect, type Page, test } from "@playwright/test";
import { DESK, openApps, openShell, step } from "./shell-helpers";

// Her work's islands (ADR 0800) on the real desk: a window that opens because one of her tools
// needed its app gathers in an island beside the person's windows, which keep the keys; the
// island's card at the edge of the app says how the work stands and brings the island into sight,
// and "My work" goes back. A window she opens for the person stays with theirs. A window she only
// looked in closes once the request ended and comes back from the card (ADR 0802). The way there
// and back glides (ADR 0804); her tasks button over the cards opens her task panel (ADR 0904), and the agent bar's
// first button the map of the person's work and every island (ADR 0969).
test.use({ viewport: DESK });

const NOTES = "endue.notes";
const TERMINAL = "endue.terminal";
const surface = (page: Page, id: string) => page.locator(`section.surface[data-surface="${id}"]`);
const card = (page: Page) => page.locator(".island-card");

async function tell(page: Page, text: string): Promise<void> {
  await page.locator("#composer-input").focus();
  await page.keyboard.type(text);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
}

/** Let the brain's next held step go. */
const go = (page: Page) =>
  page.evaluate(() => (window as unknown as { __next?: () => void }).__next?.());

/** Her brain makes the calls `script` lists, one held step at a time, and ends with `end`. */
async function brainOf(page: Page, script: unknown[], end: { text: string }) {
  await page.evaluate(
    ([script, end]) => {
      const { bridge } = window.__shell;
      const hold = window as unknown as { __next?: () => void };
      bridge.brain.say = async (_text, onStep) => {
        for (const s of script as Parameters<NonNullable<typeof onStep>>[0][]) {
          await new Promise<void>((next) => {
            hold.__next = next;
          });
          onStep?.(s);
        }
        await new Promise<void>((next) => {
          hold.__next = next;
        });
        return end as Awaited<ReturnType<typeof bridge.brain.say>>;
      };
    },
    [script, end] as const,
  );
}

/**
 * The terminal's command runs, as the core runs her call: closed, the app opens its window. The
 * run ends once the app answered, on the desk's clock, so the test does not wait for it.
 */
const runTerminal = (page: Page) =>
  page.evaluate(() => {
    void window.__shell.desk.runtime.commands.run("endue.terminal.new").catch(() => undefined);
  });

/** What the desk keeps of the islands, and where the terminal's window is on the canvas. */
const account = (page: Page) =>
  page.evaluate((id) => {
    const s = window.__shell.desk.store.get();
    const placed = (s.wm.windows[s.wm.here] ?? []).find((w) => w.id === id);
    return {
      owned: Object.keys(s.islands.owned),
      x: placed?.x,
      focused: s.focused,
      pan: s.pan[s.wm.here] ?? { x: 0, y: 0 },
      away: s.islands.away?.line ?? null,
    };
  }, TERMINAL);

const call = (callId: string, command: string, provider: string) => ({ callId, command, provider });

/** Let the canvas glide to its end: the desk's clock moves until the person is where `at` says. */
const glided = (page: Page, at: number | null) =>
  expect
    .poll(async () => {
      await step(page, 400);
      return (await account(page)).away;
    })
    .toBe(at);

test.beforeEach(async ({ page }) => {
  await openShell(page, "?apps=1&lang=en");
  await openApps(page, NOTES);
  await expect
    .poll(() => page.evaluate(() => window.__shell.desk.runtime.commands.has("endue.terminal.new")))
    .toBe(true);
  await expect(surface(page, NOTES)).toBeVisible();
  // The person works in their notes.
  await surface(page, NOTES).locator(".surface-head, header").first().click();
  await step(page, 16);
});

test("a window her tool opens gathers in an island; its card goes there and back", async ({
  page,
}) => {
  const run = call("c1", "endue.terminal.new", TERMINAL);
  await brainOf(
    page,
    [
      { kind: "tool", ...run, title: "Start the build" },
      { kind: "tool-result", ...run, ok: true },
    ],
    { text: "The build is running." },
  );
  await tell(page, "run the build");
  await step(page, 16);
  await expect(card(page)).toHaveCount(0);

  // Her call is at the terminal, and the terminal opens its window for it.
  await go(page);
  await step(page, 16);
  await runTerminal(page);
  await expect.poll(async () => (await account(page)).owned).toEqual([TERMINAL]);
  await step(page, 32);
  // A screen to the right of the person's view, which keeps the keys.
  await expect.poll(async () => (await account(page)).x ?? 0).toBeGreaterThan(DESK.width);
  expect((await account(page)).focused).toBe(NOTES);
  await expect(surface(page, NOTES)).toBeInViewport();
  await expect(surface(page, TERMINAL)).not.toBeInViewport();

  // Its card stands at the right edge: the request, how it stands, the piece of work.
  await expect(card(page)).toHaveAttribute("data-dock", "edge");
  await expect(card(page)).toHaveAttribute("data-status", "running");
  await expect(card(page).locator(".island-title")).toHaveText("run the build");
  await expect(card(page).locator(".island-row-who")).toHaveText("Terminal");
  await expect(card(page).locator(".island-row-what")).toHaveText("Start the build");
  const edge = await card(page).boundingBox();
  expect(edge && edge.x + edge.width).toBeLessThanOrEqual(DESK.width);
  expect(edge?.x).toBeGreaterThan(DESK.width / 2);

  // A press on the request brings the island into sight, the card in its own column.
  await card(page).locator(".island-title").click();
  // The canvas glides: part of the way after a few frames, the person not yet at the island.
  await expect
    .poll(async () => {
      await step(page, 16);
      return (await account(page)).pan.x;
    })
    .toBeLessThan(0);
  expect((await account(page)).away).toBeNull();
  await expect(surface(page, NOTES)).toBeInViewport();
  await glided(page, 1);
  await step(page, 32);
  await expect(surface(page, TERMINAL)).toBeInViewport();
  await expect(card(page)).toHaveAttribute("data-dock", "island");
  const column = await card(page).boundingBox();
  const there = await surface(page, TERMINAL).boundingBox();
  expect(column && there && column.x + column.width).toBeLessThanOrEqual(there?.x ?? 0);
  const frame = await page.locator(".island-frame").boundingBox();
  expect(frame && there && frame.x <= there.x && frame.y <= there.y).toBe(true);

  // "My work" goes back to where the person was.
  await page.locator(".island-home").click();
  await expect
    .poll(async () => {
      await step(page, 400);
      return (await account(page)).pan;
    })
    .toEqual({ x: 0, y: 0 });
  await step(page, 32);
  await expect(surface(page, NOTES)).toBeInViewport();
  await expect(card(page)).toHaveAttribute("data-dock", "edge");
  await expect(page.locator(".island-home")).toHaveCount(0);

  // The work ends: the card says so, and can be put away.
  await go(page);
  await step(page, 16);
  await go(page);
  await step(page, 32);
  await expect(card(page)).toHaveAttribute("data-status", "done");
  await card(page).locator(".island-dismiss").click();
  await expect(card(page)).toHaveCount(0);
  expect((await account(page)).owned).toEqual([]);
});

test("a window she only looked in closes once the request ended, and comes back from the card", async ({
  page,
}) => {
  // ADR 0802: her call only moves what the terminal shows, so its window is no result.
  const look = call("c1", "endue.terminal.find", TERMINAL);
  await brainOf(
    page,
    [
      { kind: "tool", ...look, title: "Find the last error" },
      { kind: "tool-result", ...look, ok: true },
    ],
    { text: "The last error was a missing file." },
  );
  await tell(page, "what was the last build error");
  await step(page, 16);
  await go(page);
  await step(page, 16);
  await runTerminal(page);
  await expect.poll(async () => (await account(page)).owned).toEqual([TERMINAL]);
  await step(page, 32);
  await go(page);
  await step(page, 16);
  await go(page);
  await step(page, 32);
  await expect(card(page)).toHaveAttribute("data-status", "done");
  // The request ended: a while later she closes the window, and the card says so.
  await expect(surface(page, TERMINAL)).toHaveCount(1);
  await step(page, 6_100);
  await expect(surface(page, TERMINAL)).toHaveCount(0);
  expect((await account(page)).focused).toBe(NOTES);
  const note = card(page).locator('.island-note[data-note="closed"]');
  await expect(note).toHaveText("Windows closed after use: 1");
  await expect(card(page).locator(".island-row")).toHaveCount(0);

  // Its button brings the window back into the island, which comes into sight.
  await note.getByRole("button", { name: "Reopen the windows Eris closed" }).click();
  await expect(surface(page, TERMINAL)).toHaveCount(1);
  await glided(page, 1);
  await step(page, 32);
  await expect(surface(page, TERMINAL)).toBeInViewport();
  await expect(card(page).locator(".island-note")).toHaveCount(0);
  // The person's from now on: she does not close it again.
  await step(page, 13_000);
  await expect(surface(page, TERMINAL)).toHaveCount(1);
});

test("a window she opens for the person stays with theirs", async ({ page }) => {
  const open = call("c1", "desk.apps.open", "desk");
  await brainOf(
    page,
    [
      { kind: "tool", ...open, title: "Open Terminal" },
      { kind: "tool-result", ...open, ok: true },
    ],
    { text: "Terminal is open." },
  );
  await tell(page, "open the terminal");
  await step(page, 16);
  await go(page);
  await step(page, 16);
  await runTerminal(page);
  await expect(surface(page, TERMINAL)).toBeVisible();
  await step(page, 32);
  await expect(surface(page, TERMINAL)).toBeInViewport();
  expect((await account(page)).owned).toEqual([]);
  await expect(card(page)).toHaveCount(0);
});

test("her tasks button stands in the top right and opens her task panel; no map's button stands by it", async ({
  page,
}) => {
  const run = call("c1", "endue.terminal.new", TERMINAL);
  await brainOf(
    page,
    [
      { kind: "tool", ...run, title: "Start the build" },
      { kind: "tool-result", ...run, ok: true },
    ],
    { text: "The build is running." },
  );
  await tell(page, "run the build");
  await step(page, 16);
  await go(page);
  await step(page, 16);
  await runTerminal(page);
  await expect.poll(async () => (await account(page)).owned).toEqual([TERMINAL]);
  await step(page, 32);

  // Over the cards in the top right: her tasks, how many go on, and no map's button.
  const button = page.locator(".island-tasks");
  await expect(button).toHaveAttribute("title", "Show Eris's tasks");
  await expect(button).toContainText("Tasks");
  await expect(button.locator(".island-tasks-count")).toHaveText("1");
  await expect(page.locator(".islands .bar-map")).toHaveCount(0);
  const right = async () => {
    const box = await button.boundingBox();
    return !!box && box.x > DESK.width / 2 && box.x + box.width <= DESK.width;
  };
  expect(await right()).toBe(true);
  await button.click();
  await expect(page.locator("#task-panel")).toBeVisible();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "false");

  // At the island the bar leads its column, over its card: never over its windows' title bars.
  await card(page).locator(".island-title").click();
  await glided(page, 1);
  await step(page, 32);
  await expect(page.locator(".island-dock .island-tasks")).toBeVisible();
  const bar = await page.locator(".island-dock .island-bar").boundingBox();
  const title = await card(page).boundingBox();
  expect(bar && title && bar.y + bar.height <= title.y).toBe(true);
});

test("the map shows the person's work and the island, and goes where the person chooses", async ({
  page,
}) => {
  const run = call("c1", "endue.terminal.new", TERMINAL);
  await brainOf(
    page,
    [
      { kind: "tool", ...run, title: "Start the build" },
      { kind: "tool-result", ...run, ok: true },
    ],
    { text: "The build is running." },
  );
  await tell(page, "run the build");
  await step(page, 16);
  await go(page);
  await step(page, 16);
  await runTerminal(page);
  await expect.poll(async () => (await account(page)).owned).toEqual([TERMINAL]);
  await step(page, 32);

  // The map's button stands first on the agent bar, an icon named by its tooltip.
  const button = page.locator(".sidebar .bar-map");
  await expect(page.locator(".sidebar button").first()).toHaveAttribute("data-key", "work-map");
  await expect(button).toHaveAttribute("aria-label", "Show the work map");
  await expect(button).toHaveText("");
  await button.click();
  const panel = page.getByRole("dialog", { name: "Work map" });
  await expect(panel).toBeVisible();
  const tiles = panel.locator(".island-tile");
  await expect(tiles).toHaveCount(2);
  await expect(tiles.nth(0)).toHaveAttribute("aria-current", "true");
  await expect(tiles.nth(0)).toBeFocused();
  await expect(tiles.nth(0).locator(".island-tile-name")).toHaveText("My work");
  await expect(tiles.nth(0).locator('.desk-map-window[data-window="endue.notes"]')).toHaveCount(1);
  await expect(tiles.nth(1).locator(".island-tile-name")).toHaveText("run the build");
  await expect(tiles.nth(1).locator(".island-tile-meta")).toHaveText(
    "No. 1 · Working · Windows: 1",
  );
  await expect(tiles.nth(1).locator(".desk-map-window")).toHaveCount(1);
  // The panel stays inside the app, and each tile draws its region small.
  const box = await panel.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= DESK.width).toBe(true);
  const small = await tiles.nth(1).locator(".desk-map").boundingBox();
  expect(small && small.width > 100 && small.height > 50).toBe(true);

  // The arrow keys move between them; Enter goes there and closes the map.
  await page.keyboard.press("ArrowRight");
  await expect(tiles.nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(panel).toHaveCount(0);
  await glided(page, 1);
  await step(page, 32);
  await expect(surface(page, TERMINAL)).toBeInViewport();

  // From the island the map marks it; Esc closes the map and nothing moves.
  await button.click();
  await expect(tiles.nth(1)).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  expect((await account(page)).away).toBe(1);

  // "work map" typed in the talk line opens it too; the person's own work goes back.
  await page.locator("#composer-input").focus();
  await page.keyboard.type("work map");
  await expect(page.getByRole("option").first().locator(".composer-label")).toContainText(
    "Show the work map",
  );
  await page.keyboard.press("Enter");
  await expect(panel).toBeVisible();
  await tiles.nth(0).click();
  await expect(panel).toHaveCount(0);
  await glided(page, null);
  await expect.poll(async () => (await account(page)).pan).toEqual({ x: 0, y: 0 });
});

test("the map opens before any island does, with the person's own work alone", async ({ page }) => {
  await openShell(page, "?lang=ko");
  await step(page, 100);
  await page.locator(".sidebar .bar-map").click();
  const panel = page.getByRole("dialog", { name: "작업 지도" });
  await expect(panel).toBeVisible();
  await expect(panel.locator(".island-tile")).toHaveCount(1);
  await expect(panel.locator(".islands-map-empty")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(page.locator(".sidebar .bar-map")).toBeFocused();
});

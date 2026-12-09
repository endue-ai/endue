// Who the talk line's next line goes to (ADR 0460, after FT-04 and ADR 0407): Eris, whatever window
// is in use, or the agent called up on the agent bar, whose profile then floats beside the bar; a
// press on a profile sends the line there, Backspace sends it back to Eris. An agent at work is
// joined to the window it looks at by a dashed link whose ring lies on that window's edge. The line
// is one row at rest and under the pointer, two open, every part of a row on its centre line; "who
// answers" opens the agents, the key is keycaps, and the grip shows under the pointer (ER-03);
// reduced motion changes sizes at once, and in the narrowest app nothing overflows.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import type { SurfacePlacement } from "../src/modes/types";
import { DESK, openApps, openShell, step } from "./shell-helpers";

test.use({ viewport: DESK });

/** Where the PR's frames go, when asked: `TALK_SHOTS=<dir>`, each in the dark scheme and the light. */
const SHOTS = process.env.TALK_SHOTS;

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  // Off the bar, whose tooltip would cover a profile floating beside it.
  await page.mouse.move(720, 780);
  for (const scheme of ["dark", "light"]) {
    await page.evaluate(
      (s) => window.__shell.desk.runtime.settings.set("desk.theme.scheme", s),
      scheme,
    );
    await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
    await page.screenshot({ path: join(SHOTS, `${name}-${scheme}.png`) });
  }
  await page.evaluate(() => window.__shell.desk.runtime.settings.set("desk.theme.scheme", "dark"));
}

/** Calendar and Notes on desktop 1, Notes in use. */
async function seed(page: Page, notes = { x: 600, y: 200 }) {
  await page.evaluate(async (at) => {
    const win = (id: string, x: number, y: number): SurfacePlacement => ({
      id,
      app: "endue.shell",
      x,
      y,
      w: 380,
      h: 300,
      pinned: false,
    });
    await window.__shell.wm.desktop(1);
    await window.__shell.wm.session({
      1: {
        surfaces: [win("calendar", 120, 160), win("notes", at.x, at.y)],
        eris: null,
        rail: { visible: true },
        drawer: { visible: true },
      },
    });
    await window.__shell.wm.focus("notes");
  }, notes);
}

const pill = (page: Page) => page.locator(".talk-pill");
const chip = (page: Page) => page.locator(".talk-chip-pin");

/** The vertical centres of the visible parts of the line, by selector. */
const centres = (page: Page, parts: string[]) =>
  page.evaluate(
    (selectors) =>
      selectors.map((q) => {
        const el = document.querySelector<HTMLElement>(q);
        const r = el?.getBoundingClientRect();
        return r && r.height > 0 ? r.top + r.height / 2 : null;
      }),
    parts,
  );

function oneLine(ys: (number | null)[]) {
  const shown = ys.filter((y): y is number => y !== null);
  expect(shown.length).toBeGreaterThan(1);
  for (const y of shown) expect(Math.abs(y - (shown[0] as number))).toBeLessThanOrEqual(1);
}

const claude = (page: Page) => page.locator('.agent-float[data-view="local:claude"]');

test("the line goes to Eris whatever window is in use, and to the agent called up on the bar", async ({
  page,
}) => {
  await openShell(page, "?lang=en&local-agents=1");
  await seed(page);
  // Notes in use names nothing: the line goes to Eris.
  await expect(page.locator(".talk-chip")).toBeHidden();
  await expect(page.getByRole("button", { name: "Talk to Eris", exact: true })).toBeVisible();
  // A press on Claude Code in the bar opens its screen and floats its profile, the one chosen.
  await page.locator('.sidebar [data-local-agent="claude"]').click();
  await expect(claude(page)).toBeVisible();
  await expect(claude(page)).toHaveAttribute("data-chosen", "");
  await expect(chip(page)).toHaveAccessibleName("To Claude Code");
  await expect(page.locator('[data-local-view="claude"]')).toBeVisible();
  // It floats beside its row on the bar, never over it.
  const row = await page.locator('.sidebar [data-local-agent="claude"]').boundingBox();
  const face = await claude(page).boundingBox();
  expect(row && face && face.x >= row.x + row.width).toBe(true);
  await shot(page, "talk-agent");
  // Backspace in the empty field sends the line to Eris again; the profile keeps floating.
  await page.getByRole("button", { name: "Talk to Claude Code", exact: true }).first().click();
  await page.keyboard.press("Backspace");
  await expect(page.locator(".talk-chip")).toBeHidden();
  await expect(claude(page)).not.toHaveAttribute("data-chosen", "");
  // A press on the profile sends it there again, with the caret in the line.
  await claude(page).locator(".agent-float-face").click();
  await expect(chip(page)).toHaveAccessibleName("To Claude Code");
  await expect(page.locator("#composer-input")).toBeFocused();
  // Its close button puts it away, and the line goes to Eris.
  await claude(page).hover();
  await claude(page).getByRole("button", { name: "Put Claude Code's profile away" }).click();
  await expect(claude(page)).toHaveCount(0);
  await expect(page.locator(".talk-chip")).toBeHidden();
});

test("an agent at work links to the window it looks at, and again after the window moves", async ({
  page,
}) => {
  await openShell(page, "?lang=en&local-agents=1");
  await seed(page);
  await page.locator('.sidebar [data-local-agent="claude"]').click();
  await expect(claude(page)).toBeVisible();
  // Idle, no link.
  await expect(page.locator(".talk-link")).toHaveCount(0);
  await page.evaluate(() =>
    window.__shell.desk.store.set((s) => ({
      localRuns: [
        {
          runId: "e2e-run",
          agent: "claude",
          caller: "desk",
          prompt: "Tidy the notes",
          cwd: "/tmp",
          access: "read-only",
          state: "running",
          startedAt: new Date(Date.now() - 65_000).toISOString(),
          text: "",
          tools: 0,
        },
        ...s.localRuns,
      ],
    })),
  );
  await expect(claude(page)).toHaveAttribute("data-presence", "working");
  const screen = await page.evaluate(
    () =>
      Object.values(window.__shell.desk.store.get().wm.windows)
        .flat()
        .find((w) => w.id === "local:claude" || w.tabs?.some((t) => t.view === "local:claude"))?.id,
  );
  if (!screen) throw new Error("no screen for Claude Code");
  const ringOnEdge = async () => {
    await step(page, 700);
    const { ring, box } = await page.evaluate((id) => {
      const r = document.querySelector(".talk-link-ring")?.getBoundingClientRect();
      const w = [...document.querySelectorAll<HTMLElement>(".surface[data-surface]")]
        .find((el) => el.dataset.surface === id)
        ?.getBoundingClientRect();
      return {
        ring: r && { x: r.left + r.width / 2, y: r.top + r.height / 2 },
        box: w && { l: w.left, t: w.top, r: w.right, b: w.bottom },
      };
    }, screen);
    if (!ring || !box) throw new Error("no link or no window");
    const near = (a: number, b: number) => Math.abs(a - b) <= 1.5;
    const onEdge =
      ((near(ring.x, box.l) || near(ring.x, box.r)) &&
        ring.y >= box.t - 1.5 &&
        ring.y <= box.b + 1.5) ||
      ((near(ring.y, box.t) || near(ring.y, box.b)) &&
        ring.x >= box.l - 1.5 &&
        ring.x <= box.r + 1.5);
    expect(onEdge, JSON.stringify({ ring, box })).toBe(true);
    return ring;
  };
  await expect(page.locator(".talk-link")).toHaveCount(1);
  const before = await ringOnEdge();
  await shot(page, "talk-agent-link");
  await page.evaluate((id) => window.__shell.wm.move(id, -240, 80), screen);
  const after = await ringOnEdge();
  expect(after).not.toEqual(before);
  // Done, the link goes.
  await page.evaluate(() =>
    window.__shell.desk.store.set((s) => ({
      localRuns: s.localRuns.map((r) => (r.runId === "e2e-run" ? { ...r, state: "done" } : r)),
    })),
  );
  await expect(page.locator(".talk-link")).toHaveCount(0);
});

test("one row at rest and under the pointer, two open, each row on its centre line", async ({
  page,
}) => {
  await openShell(page, "?lang=en");
  await seed(page);
  const row = [".talk-launch .talk-orb", ".talk-hint", ".talk-shortcut"];
  oneLine(await centres(page, row));
  // At rest the grip waits for the pointer.
  await expect(page.locator(".talk-grip")).toBeHidden();
  const rest = await pill(page).boundingBox();
  expect(rest && [Math.round(rest.width), Math.round(rest.height)]).toEqual([440, 40]);
  await shot(page, "talk-rest");
  await pill(page).hover();
  await step(page, 400);
  const hover = await pill(page).boundingBox();
  expect(hover && [Math.round(hover.width), Math.round(hover.height)]).toEqual([560, 40]);
  // It grows from its centre.
  expect(hover && rest && Math.round(hover.x + hover.width / 2)).toBe(
    rest && Math.round(rest.x + rest.width / 2),
  );
  // Under the pointer the grip leads the row, before the orb.
  oneLine(await centres(page, [".talk-grip", ...row]));
  const lead = await page.locator(".talk-grip").boundingBox();
  const orb = await page.locator(".talk-launch .talk-orb").boundingBox();
  expect(lead && orb && lead.x + lead.width <= orb.x).toBe(true);
  await shot(page, "talk-hover");
  await page.getByRole("button", { name: "Talk to Eris", exact: true }).click();
  await step(page, 400);
  const open = await pill(page).boundingBox();
  expect(open && [Math.round(open.width), Math.round(open.height)]).toEqual([640, 96]);
  oneLine(await centres(page, [".talk-grip", ".talk-who"]));
  await shot(page, "talk-open");
  oneLine(
    await centres(page, [
      ".talk-field-orb",
      ".composer-input",
      ".talk-agent-button",
      ".talk-mic",
      ".talk-shortcut",
    ]),
  );
});

test("reduced motion changes sizes at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openShell(page, "?lang=en");
  await pill(page).hover();
  const hover = await pill(page).boundingBox();
  expect(hover && Math.round(hover.width)).toBe(560);
});

// The shell is never narrower than 1024 (shell.css), so its narrowest app stands for "360 px".
test("in the narrowest app nothing overflows the open line", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 600 });
  await openShell(page, "?lang=en");
  await seed(page, { x: 20, y: 80 });
  await page.evaluate(() => document.querySelector<HTMLButtonElement>(".talk-launch")?.click());
  await step(page, 400);
  const spill = await page.evaluate(() => {
    const line = document.querySelector(".talk-pill")?.getBoundingClientRect();
    if (!line) return ["no line"];
    const out: string[] = [];
    if (line.left < 0 || line.right > window.innerWidth) out.push("line");
    for (const el of document.querySelectorAll<HTMLElement>(".talk-pill > *:not([hidden])")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || el.matches(".popover")) continue;
      const outside = r.left < line.left - 0.5 || r.right > line.right + 0.5;
      if (outside || r.top < line.top - 0.5 || r.bottom > line.bottom + 0.5) out.push(el.className);
    }
    return out;
  });
  expect(spill).toEqual([]);
  await shot(page, "talk-narrow");
});

test("the answers button opens Eris and the agents, the key is keycaps, and the grip shows under the pointer", async ({
  page,
}) => {
  await openShell(page, "?lang=en");
  await seed(page);
  await page.mouse.move(10, 10);
  const grip = page.locator(".talk-grip");
  // No agent works: no link, under the pointer or not (ADR 0460).
  const link = page.locator(".talk-link");
  // The key: one keycap per key.
  await expect(page.locator(".talk-shortcut kbd.kbd")).toHaveText(["⌥", "Space"]);
  // At rest, no grip.
  await expect(grip).toBeHidden();
  await expect(link).toHaveCount(0);
  // Under the pointer: the grip.
  await pill(page).hover();
  await step(page, 400);
  await expect(grip).toBeVisible();
  await expect(link).toHaveCount(0);
  // The keyboard on the line widens it; the grip waits for the pointer.
  await page.mouse.move(10, 10);
  await page.locator(".talk-launch").focus();
  await step(page, 400);
  await expect(pill(page)).toHaveAttribute("data-state", "hover");
  await expect(grip).toBeHidden();
  // Open, the grip keeps its cell and shows under the pointer.
  await page.keyboard.press("Enter");
  await step(page, 400);
  await expect(pill(page)).toHaveAttribute("data-state", "edit");
  await expect(grip).toBeHidden();
  await pill(page).hover();
  await expect(grip).toBeVisible();
  // "Who answers" is a button that opens the agents, as + does.
  const who = page.locator(".talk-who");
  await expect(who).toHaveRole("button");
  await expect(who).toHaveText(/ answers$/);
  await expect(who).toHaveAttribute("aria-expanded", "false");
  await who.click();
  await expect(page.locator(".talk-agent-list")).toBeVisible();
  await expect(page.locator(".talk-agent-list .talk-agent-name").first()).toHaveText("Eris");
  await expect(who).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator(".talk-agent-list")).toBeHidden();
});

test("an app's window in use names nothing: the line goes to Eris", async ({ page }) => {
  await openShell(page, "?testApps=1&lang=en");
  await openApps(page);
  await page.evaluate(() => window.__shell.wm.focus("test.counter"));
  await expect(page.locator(".talk-chip")).toBeHidden();
  await expect(page.getByRole("button", { name: "Talk to Eris", exact: true })).toBeVisible();
});

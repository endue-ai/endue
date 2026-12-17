import type { Locator, Page } from "@playwright/test";
import { compileDesignSystem, type DesignRecipe } from "../../ui/src/design";
import { cssVariables } from "../../ui/src/tokens";

export const DESK = { width: 1440, height: 900 };

/** Open the shell fixture and wait until the saved desk is restored. */
export async function openShell(page: Page, query = ""): Promise<void> {
  await page.goto(`/shell.html${query}`);
  await page.waitForFunction(() => window.__shell !== undefined);
  await page.evaluate(() => window.__shell.desk.ready);
}

/**
 * Open an agent's window from the agent bar: a press on its row floats its profile and sends the
 * talk line to it, opening no window (ADR 0793); the profile's open button opens the window. The
 * pointer leaves the bar first, whose tooltip lies over the profile beside it.
 */
export async function openAgentWindow(page: Page, row: string | Locator): Promise<void> {
  await (typeof row === "string" ? page.locator(row) : row).click();
  const float = page.locator(".agent-float[data-chosen]");
  const box = await float.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await float.locator(".agent-float-open").click();
}

/**
 * Open the windows of apps `ids`, or of every app that is on: a first start opens none, and the
 * next ones those open before (ADR 0456).
 */
export async function openApps(page: Page, ...ids: string[]): Promise<void> {
  await page.evaluate(async (ids) => {
    const { apps } = window.__shell.desk.runtime;
    await apps?.ready;
    for (const id of ids.length > 0 ? ids : (apps?.mounted() ?? [])) apps?.wake(id);
  }, ids);
}

/**
 * Put a window in the drawer, the one in use when none is named: desk.windows.put-away, as the
 * palette runs it. No title bar's tool does (issue 280).
 */
export function putAway(page: Page, id?: string): Promise<unknown> {
  return page.evaluate(
    (window_) =>
      window.__shell.desk.runtime.commands.run(
        "desk.windows.put-away",
        window_ ? { window: window_ } : {},
      ),
    id,
  );
}

/** Put app windows side by side, the first on the left: as they open, one lies over the other. */
export function sideBySide(page: Page, ids: string[]): Promise<unknown> {
  return page.evaluate(
    (all) =>
      Promise.all(
        all.map((id, i) =>
          window.__shell.wm.place(id, { x: 104 + i * 393, y: 190, w: 381, h: 261 }),
        ),
      ),
    ids,
  );
}

/**
 * Window `id`'s menu, opened by a click on the tool on its title bar (ADR 0255): the desk's one
 * window menu (ADR 0117), with New tab, Maximize or restore, Floating mode, Pin and Put in drawer
 * above its "Move to" rows.
 */
export async function windowMenu(page: Page, id: string): Promise<Locator> {
  const section = page.locator(`section.surface[data-surface="${id}"]`);
  await section.locator('.surface-tools [aria-haspopup="menu"]').click();
  const menu = page.locator(".desktops-menu");
  await menu.waitFor();
  return menu;
}

/** The theme studio lives in Settings > Appearance; Settings is a row of the avatar's menu. */
export async function openThemes(page: Page): Promise<void> {
  await page.locator(".account-profile").click();
  await page.locator('.account-popover [data-key="account-settings"]').click();
  const settings = page.locator(".desk-settings");
  await settings.locator('[data-key="settings-appearance"]').click();
  await settings.locator('[data-key="settings-themes"]').click();
}

export const TAB_STYLES = ["segment", "boxed", "pill", "underline"] as const;

/** Put a design system's component tokens on the page's root, as the desk does. */
export function wear(page: Page, recipe: DesignRecipe): Promise<void> {
  return page.evaluate(
    (variables) => {
      for (const [name, value] of Object.entries(variables))
        document.documentElement.style.setProperty(name, value);
    },
    cssVariables(compileDesignSystem(recipe)),
  );
}

/** The segments in `box`, by name, whose words take a second line or lie outside, or which do. */
export function misfits(box: Locator): Promise<string[]> {
  return box.evaluate((el) => {
    const inside = (a: DOMRect, b: DOMRect) =>
      a.left > b.left - 1 && a.right < b.right + 1 && a.top > b.top - 1 && a.bottom < b.bottom + 1;
    const fits = (segment: Element) => {
      const range = document.createRange();
      range.selectNodeContents(segment);
      const words = range.getBoundingClientRect();
      const at = segment.getBoundingClientRect();
      const oneLine = words.height < 2 * Number.parseFloat(getComputedStyle(segment).fontSize);
      return oneLine && inside(words, at) && inside(at, el.getBoundingClientRect());
    };
    return [...el.querySelectorAll(".segment")]
      .filter((segment) => !fits(segment))
      .map((segment) => segment.textContent ?? "");
  });
}

/** Advance the manual clock by `ms` in 16 ms frames. */
export function step(page: Page, ms: number): Promise<void> {
  return page.evaluate((m) => window.__shell.step(m), ms);
}

/** Count the controls filled with the primary fill (thin progress lines excluded). */
export function primaryFills(page: Page): Promise<number> {
  return page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.background = "var(--desk-primary)";
    document.body.append(probe);
    const primary = getComputedStyle(probe).backgroundColor;
    probe.remove();
    // Filled controls only: the fill is ink, the text colour in Stone, so a dot or mark drawn in the
    // text colour (a desktop's map) shares its colour without being a filled button (ADR 0265).
    return [
      ...document.querySelectorAll("#desk button, #desk a[href], #desk [role='button']"),
    ].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.height > 2 && r.width > 0 && getComputedStyle(el).backgroundColor === primary;
    }).length;
  });
}

/**
 * Which of the top chips (the profile switcher, the desktops) lie over a window's title or its
 * tools: none for a filled window, whose title bar keeps clear of them (surface/clearance.ts).
 */
export function chipsOverTitle(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((sel) => {
    const parts = [...document.querySelectorAll(`${sel} .surface-title > *`)].map((el) =>
      el.getBoundingClientRect(),
    );
    if (parts.length === 0) throw new Error(`no title in ${sel}`);
    const chips = [...document.querySelectorAll<HTMLElement>(".modes-row, .desktops")];
    return chips
      .filter((chip) => {
        const b = chip.getBoundingClientRect();
        return parts.some(
          (w) =>
            w.width > 0 &&
            b.left < w.right &&
            w.left < b.right &&
            b.top < w.bottom &&
            w.top < b.bottom,
        );
      })
      .map((chip) => chip.className);
  }, selector);
}

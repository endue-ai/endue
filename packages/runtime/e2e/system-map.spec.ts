import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { notebook } from "../../../apps/system-map/tests/reports.js";
import { reports } from "../../../apps/system-map/ui/collect.js";

const app = join(import.meta.dirname, "../../../apps/system-map");
const catalog = readFileSync(join(app, "messages/en.json"), "utf8");

// Exercise the production page and collectors with deterministic process events in the browser.
const host = (granted: boolean) => `
  const reports = ${JSON.stringify(reports)};
  const values = ${JSON.stringify(notebook)};
  function print(argv) {
    const [key] = Object.entries(reports).find(([, it]) => it.join() === argv.join()) ?? [];
    return key ? values[key] : values.files["field-notes"];
  }
  export function defineUiApp(app) {
    const listeners = new Set();
    let next = 0;
    app.mount({
      messages: {
        t: (key, params = {}) =>
          (${catalog}[key] ?? key).replace(/{(\\w+)}/g, (_, name) => params[name] ?? ""),
        language: () => "en", onChange: () => () => {}
      },
      perm: {request: async () => ({granted: true})},
      bridge: {
        onEvent: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
        async call(method, {command, args}) {
          if (method === "perm.query") return {grants: ${granted} ? [{duration: "always"}] : []};
          const procId = String(++next);
          const data = print([command, ...args]);
          for (const fn of listeners) {
            fn({event:"proc.output", data:{procId, stream:"stdout", encoding:"utf8", data}});
            fn({event:"proc.exit", data:{procId, code:0}});
          }
          return {procId};
        }
      }
    });
  }
`;

type Scheme = "dark" | "light";

async function open(
  page: Page,
  scheme: Scheme,
  size: { width: number; height: number },
  granted = false,
) {
  await page.setViewportSize(size);
  await page.emulateMedia({
    colorScheme: scheme,
    reducedMotion: "reduce",
    forcedColors: scheme === "dark" ? "active" : "none",
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "userAgentData", { value: { platform: "macOS" } });
  });
  await page.route("**/_desk/app-sdk.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: host(granted) }),
  );
  await page.route("**/system-map-fixture/*", (route) => {
    const name = basename(new URL(route.request().url()).pathname);
    return route.fulfill({ path: join(app, "ui", name) });
  });
  await page.goto("/system-map-fixture/index.html");
}

/** Wait until the page has drawn itself for its size, and for what that changed. */
const settled = (page: Page) =>
  page.evaluate(async () => {
    for (let i = 0; i < 10; i++) await new Promise(requestAnimationFrame);
  });

const width = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

for (const scheme of ["dark", "light"] as const) {
  test(`System map opens interface details at 360px in ${scheme}`, async ({ page }) => {
    await open(page, scheme, { width: 360, height: 700 });
    await page.getByRole("button", { name: "Read system" }).click();
    await page.locator('[data-id="network"]').click();
    await page.locator('[data-id="interfaces"]').click();
    await page.locator("#hierarchy").getByRole("button", { name: "en0" }).press("Enter");
    await expect(page.getByRole("heading", { name: "en0" })).toBeVisible();
    await expect(page.locator("#details")).toContainText("192.0.2.5");
    expect(await width(page)).toBeLessThanOrEqual(360);

    // The map keeps its size and moves in its own frame, from this Mac outwards.
    await page.getByRole("button", { name: "Map", exact: true }).click();
    await expect(page.locator('[data-kind="mac"]')).toBeInViewport({ ratio: 0.9 });
    expect(await width(page)).toBeLessThanOrEqual(360);
  });

  test(`System map shows the whole map and its paths at once in ${scheme}`, async ({ page }) => {
    const size = { width: 1280, height: 820 };
    await open(page, scheme, size, true);
    const spots = page.locator("#scene [data-spot]");
    await expect(spots).toHaveCount(23);
    for (const spot of await spots.all()) await expect(spot).toBeInViewport({ ratio: 1 });
    await expect(page.locator("#panel")).toBeInViewport({ ratio: 1 });
    expect(await width(page)).toBeLessThanOrEqual(size.width);

    // No name of a line lies over a cell, a thing outside, the panel or another name.
    const overlaps = await page.evaluate(() => {
      const box = (el: Element) => el.getBoundingClientRect();
      const tags = [...document.querySelectorAll(".tag")];
      const others = document.querySelectorAll(
        '#panel, #scene :is(.glyph, .letter), #scene :is([data-kind="cell"], [data-kind="hub"], [data-kind="mac"], [data-kind="outside"]) :is(.name, .note)',
      );
      return tags.flatMap((tag, i) =>
        [...others, ...tags.slice(i + 1)]
          .filter((other) => {
            const [a, b] = [box(tag), box(other)];
            return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
          })
          .map((other) => `${tag.textContent} over ${other.textContent}`),
      );
    });
    expect(overlaps).toEqual([]);

    // A path can be followed alone, and an item by keyboard.
    const tags = page.locator(".tag:visible");
    await expect(tags).toHaveCount(7);
    await page.locator("#panel").getByRole("button", { name: "File access" }).click();
    await expect(tags).toHaveText(["2Reads files", "2USB data"]);
    await page.getByRole("button", { name: "All paths" }).click();
    const finder = page.locator("#scene").getByRole("button", { name: "Finder" });
    await finder.press("Enter");
    await expect(page.locator("#panel")).toContainText("Finder → USB controller: Reads files");
    await page.keyboard.press("Escape");
    await expect(page.locator("#panel")).toContainText("Paths in use");
    await expect(finder).toBeFocused();

    // The paths stand below the map in a low window, and over its corner again in a taller one.
    const board = page.locator("#board");
    await page.setViewportSize({ width: 1280, height: 700 });
    await settled(page);
    await expect(board).toHaveAttribute("data-docked");
    await page.setViewportSize(size);
    await expect(board).not.toHaveAttribute("data-docked");
    await expect(page.locator("#panel")).toBeInViewport({ ratio: 1 });
  });
}

test("the 3D camera turns and its selected branch opens in the list", async ({ page }) => {
  await open(page, "light", { width: 960, height: 700 }, true);
  await page.getByRole("button", { name: "3D map" }).click();
  const scene = page.getByRole("region", { name: "System overview" });
  const network = scene.locator('[data-map-node="network"]');
  await expect(network).toBeVisible();
  await settled(page);
  const opening = await network.getAttribute("style");
  expect(opening).toMatch(/left:/);
  await page.getByRole("button", { name: "Rotate right" }).click();
  await expect(network).not.toHaveAttribute("style", opening ?? "");
  const top = page.getByRole("button", { name: "Top view" });
  await top.click();
  await expect(top).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Reset view" }).click();
  await expect(top).toHaveAttribute("aria-pressed", "false");
  await expect(network).toHaveAttribute("style", opening ?? "");
  await network.click();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(page.locator("#detail-title")).toHaveText("Network");
});

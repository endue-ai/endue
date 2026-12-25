import { expect, type Page, test } from "@playwright/test";
import { TAB_STYLES, wear } from "./shell-helpers";

test("Notes shares the design scale and follows live theme and reduced-motion changes", async ({
  page,
}) => {
  const failures: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/_desk/") && response.status() >= 400)
      failures.push(response.url());
  });
  await page.goto("/design-system.html");
  await page.waitForFunction(() => window.__desk !== undefined);
  await page.evaluate(() => window.__desk.runtime.apps?.ready);
  const frame = page.frameLocator('[data-surface="endue.notes"] iframe');
  await expect(frame.locator("html")).toHaveAttribute("data-scheme", "dark");
  await expect(frame.locator('link[href="/_desk/tokens.css"]')).toHaveCount(1);
  await expect(frame.locator('link[href="/_desk/base.css"]')).toHaveCount(1);
  await expect(frame.locator("body")).toHaveCSS("font-size", "14px");
  await expect(frame.locator("body")).toHaveCSS("padding-left", "12px");
  await expect(frame.locator("body")).toHaveCSS("background-color", "rgb(29, 28, 25)");
  const variable = (name: string) =>
    frame
      .locator("html")
      .evaluate((root, property) => getComputedStyle(root).getPropertyValue(property).trim(), name);
  expect(await variable("--desk-primary-text")).toBe("#f3f1ec");
  expect(await variable("--desk-motion-fast")).toBe("150ms");
  // The engine's own parts follow the theme from tokens.css (#156): the scheme of its controls, and
  // scrollbars with the theme's control colour on a clear track, never the engine's light ones.
  const native = () =>
    frame.locator("html").evaluate((root) => {
      const probe = root.ownerDocument.createElement("i");
      probe.style.color = "var(--desk-input)";
      root.append(probe);
      const thumb = getComputedStyle(probe).color;
      probe.remove();
      const style = getComputedStyle(root);
      return { scheme: style.colorScheme, bars: style.scrollbarColor, thumb };
    });
  const dark = await native();
  expect(dark).toEqual({
    scheme: "dark",
    bars: "rgb(133, 129, 119) rgba(0, 0, 0, 0)",
    thumb: "rgb(133, 129, 119)",
  });
  await page.evaluate(() => window.__desk.runtime.commands.run("desk.theme.light"));
  await expect(frame.locator("html")).toHaveAttribute("data-scheme", "light");
  await expect(frame.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect.poll(() => variable("--desk-primary-text")).toBe("#18171a");
  const light = await native();
  expect(light.scheme).toBe("light");
  expect(light.bars).toBe(`${light.thumb} rgba(0, 0, 0, 0)`);
  expect(light.thumb).not.toBe(dark.thumb);
  await page.evaluate(() => window.__desk.runtime.commands.run("desk.theme.motion"));
  await expect(frame.locator("html")).toHaveAttribute("data-motion", "reduce");
  expect(await variable("--desk-motion-fast")).toBe("0ms");
  expect(failures).toEqual([]);
});

test("paper stays Ink when the scheme turns dark", async ({ page }) => {
  await page.goto("/design-system.html");
  await page.waitForFunction(() => window.__desk !== undefined);
  await page.evaluate(() => window.__desk.runtime.apps?.ready);
  const frame = page.frameLocator('[data-surface="endue.notes"] iframe');
  await expect(frame.locator("html")).toHaveAttribute("data-scheme", "dark");
  await frame.locator("body").evaluate((body) => {
    const sheet = body.ownerDocument.createElement("div");
    sheet.className = "desk-paper";
    sheet.id = "paper-probe";
    sheet.innerHTML = '<p class="desk-muted">A muted line</p>';
    body.append(sheet);
  });
  const paper = frame.locator("#paper-probe");
  const ink = {
    background: "rgb(255, 255, 255)",
    text: "rgb(24, 23, 26)",
    muted: "rgb(106, 102, 104)",
  };
  const read = () =>
    paper.evaluate((el) => ({
      background: getComputedStyle(el).backgroundColor,
      text: getComputedStyle(el).color,
      muted: getComputedStyle(el.querySelector("p") as Element).color,
    }));
  // On Stone the page around it is dark, and the paper is still Ink.
  await expect(frame.locator("body")).toHaveCSS("background-color", "rgb(29, 28, 25)");
  await expect.poll(read).toEqual(ink);
  await page.evaluate(() => window.__desk.runtime.commands.run("desk.theme.light"));
  await expect(frame.locator("html")).toHaveAttribute("data-scheme", "light");
  await expect.poll(read).toEqual(ink);
  await page.evaluate(() => window.__desk.runtime.commands.run("desk.theme.dark"));
  await expect(frame.locator("html")).toHaveAttribute("data-scheme", "dark");
  await expect.poll(read).toEqual(ink);
});

/** A page with one kit tab in its group, under the kit's sheets and `sheets`. */
async function openTabs(page: Page, className: string, sheets: string[] = []) {
  await page.route("**/tabs-fixture.html", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en"><title>Tabs</title>
        ${["/_desk/tokens.css", "/_desk/base.css", ...sheets]
          .map((href) => `<link rel="stylesheet" href="${href}" />`)
          .join("")}
        <div class="${className}"><button class="desk-tab">One</button></div>`,
    }),
  );
  await page.goto("/tabs-fixture.html");
  /** The heights of the group and its tab with tabs of `style` and `size`. */
  return async (style: (typeof TAB_STYLES)[number], size: "sm" | "md") => {
    await wear(page, { tabs: { style, size } });
    return page.evaluate(() =>
      [".desk-tabs", ".desk-tab"].map(
        (selector) => document.querySelector(selector)?.getBoundingClientRect().height,
      ),
    );
  };
}

// The tabs' height is the control's (32 for sm, 40 for md) in every style: a segment's items give up
// their track's padding, 4 above and below, and the other styles have none to give up.
test("the kit's tabs are as high as their size says in all four styles", async ({ page }) => {
  const heights = await openTabs(page, "desk-tabs");
  const measured: Record<string, unknown> = {};
  for (const style of TAB_STYLES)
    measured[style] = [await heights(style, "sm"), await heights(style, "md")];
  const whole = [
    [32, 32],
    [40, 40],
  ];
  const inTrack = [
    [32, 24],
    [40, 32],
  ];
  expect(measured).toEqual({ segment: inTrack, boxed: whole, pill: whole, underline: whole });
});

// Git Studio's list and diff switches sit in a line of small text: 24 high whatever the size is.
test("Git Studio's small tabs keep their own height in all four styles", async ({ page }) => {
  const sheet = "/apps/endue.git-studio/ui/style-panel.css";
  const heights = await openTabs(page, "desk-tabs mini-tabs", [sheet]);
  for (const style of TAB_STYLES)
    for (const size of ["sm", "md"] as const)
      expect((await heights(style, size))[1], `${style} ${size}`).toBe(24);
});

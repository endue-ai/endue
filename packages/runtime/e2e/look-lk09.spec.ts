// LK-09 (#1473): the system apps read like one product. Each app's own page, on the SDK's test host
// with the data it needs (its unit fixtures, the bridge vectors or its dev preview's made-up home),
// in light and dark at 962x680: a window page opens with a page header, nothing sticks out at 360px
// wide, and every page leaves a picture of itself, the page alone at scale 1, for the PR.
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { DEFAULT_THEME_SETTINGS, resolveTheme } from "../src/theme";
import { at, json, LOOKS, type Look, repo, type Scheme } from "./look-lk09-looks";

const { themes } = json("apps/theme/app.json").contributes;
const themeOf = (scheme: Scheme) => ({
  ...resolveTheme(
    themes,
    { ...DEFAULT_THEME_SETTINGS, scheme },
    { dark: scheme === "dark", highContrast: false, reducedMotion: true },
  ),
  reducedMotion: true,
});

/** The SDK the page imports: the real one, on a test host holding the app's words, grants and data. */
function sdk(look: Look) {
  const manifest = json(`apps/${look.app}/app.json`);
  const data = {
    ...look.data,
    words: json(`apps/${look.app}/messages/en.json`),
    grants: manifest.permissions ?? [],
    commands: manifest.contributes?.commands ?? [],
    themes: { light: themeOf("light"), dark: themeOf("dark") },
  };
  return `
  import * as real from "${at("packages/app-sdk/src/index.ts")}";
  import { createTestHost } from "${at("packages/app-sdk/src/testing/index.ts")}";
  export * from "${at("packages/app-sdk/src/index.ts")}";
  const data = ${JSON.stringify(data)};
  const fail = (code) => { throw Object.assign(new Error(code), { code }); };
  let host;
  let look = {};
  ${look.setup ?? ""}
  host = createTestHost({
    appId: "${look.id}",
    messages: { folder: "messages", catalogs: { en: data.words } },
    grants: data.grants,
    manifestCommands: data.commands,
    ...look,
  });
  window.__host = host;
  const theme = data.themes[matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"];
  const root = document.documentElement;
  for (const [name, value] of Object.entries(theme.variables)) root.style.setProperty(name, value);
  Object.assign(root.dataset, { scheme: theme.scheme, contrast: theme.contrast, motion: "reduce" });
  export function defineUiApp(app) {
    const ctx = real.defineUiApp(app, host.transport);
    host.theme(theme);
    return ctx;
  }
`;
}

async function serve(page: Page, look: Look) {
  if (look.now) await page.clock.setFixedTime(new Date(look.now));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "userAgentData", { value: { platform: "macOS" } });
  });
  await page.route("**/_desk/app-sdk.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: sdk(look) }),
  );
  await page.route(`**/look/${look.app}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    const name = pathname.slice(pathname.indexOf(`/look/${look.app}/`) + look.app.length + 7);
    return route.fulfill({ path: join(repo, "apps", look.app, name) });
  });
}

/** What sticks out sideways at the page's width: the page, or a box no scrolling box holds. */
const cut = (page: Page) =>
  page.evaluate(() => {
    const scrolls = (el: Element | null): boolean =>
      el !== null &&
      el !== document.body &&
      (/auto|scroll|hidden|clip/.test(getComputedStyle(el).overflowX) || scrolls(el.parentElement));
    const wide = [...document.querySelectorAll("body *")].filter((el) => {
      const box = el.getBoundingClientRect();
      return box.width > 0 && box.right > innerWidth + 1 && !scrolls(el.parentElement);
    });
    const page =
      document.documentElement.scrollWidth > innerWidth + 1 ? [document.documentElement] : [];
    return [...page, ...wide]
      .slice(0, 5)
      .map((el) => `${el.tagName}#${el.id}.${el.getAttribute("class") ?? ""}`);
  });
/** Visible text under 11px outside a drawing, and the body's size: the roles say 14px, 11px at least. */
const roles = (page: Page) =>
  page.evaluate(() => {
    const small = [...document.querySelectorAll("body *")]
      .filter((el) => !el.closest("svg, canvas, [aria-hidden=true]") && el.checkVisibility())
      .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()))
      .filter((el) => Number.parseFloat(getComputedStyle(el).fontSize) < 11)
      .map((el) => `${el.tagName}.${el.getAttribute("class") ?? ""}`);
    return { body: getComputedStyle(document.body).fontSize, small: small.slice(0, 5) };
  });

test.use({ viewport: { width: 962, height: 680 }, deviceScaleFactor: 1 });

for (const look of LOOKS)
  for (const scheme of ["light", "dark"] as const)
    test(`${look.id} ${look.pages[0]?.[0]} in ${scheme}: a header, the text roles, the set's icons and 360 px`, async ({
      page,
    }, info) => {
      const errors: string[] = [];
      page.on("pageerror", (err) => errors.push(err.message));
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await serve(page, look);
      const size = look.size ?? { width: 962, height: 680 };
      await page.setViewportSize(size);
      await page.goto(`/look/${look.app}/${look.entry ?? "ui/index.html"}`);
      // A page without the SDK (the computer's banner) wears the theme as the desk puts it on.
      await page.evaluate((theme) => {
        const root = document.documentElement;
        for (const [name, value] of Object.entries(theme.variables))
          root.style.setProperty(name, value as string);
        root.dataset.scheme = theme.scheme;
      }, themeOf(scheme));
      await expect(page.locator(look.ready).first()).toBeAttached();
      for (const [name, step] of look.pages) {
        await step?.(page);
        await page.waitForTimeout(150);
        if (look.headerAt !== null && name === (look.headerAt ?? look.pages[0]?.[0])) {
          const header = page.locator(".desk-header:visible").first();
          await expect.soft(header.locator(".desk-header-title"), "a page header").toBeVisible();
          const filled = header.locator(".desk-btn-primary:visible, desk-button[variant=primary]");
          expect.soft(await filled.count(), "one filled button").toBeLessThanOrEqual(1);
          // Its own SVG only: a <desk-icon> draws the set's inside its shadow root.
          const own = await header.evaluate((el) => el.querySelectorAll("svg").length);
          expect.soft(own, "the header draws no SVG of its own").toBe(0);
        }
        expect.soft(await roles(page), `${look.app} ${name}: the text roles`).toEqual({
          body: "14px",
          small: [],
        });
        await page.screenshot({ path: info.outputPath(`${look.app}-${name}-${scheme}.png`) });
        await page.setViewportSize({ width: 360, height: 680 });
        expect.soft(await cut(page), `${look.app} ${name} at 360px`).toEqual([]);
        await page.setViewportSize(size);
      }
      expect(errors).toEqual([]);
    });

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { DEFAULT_THEME_SETTINGS, resolveTheme } from "../src/theme";

// Usage (#865): the app's own page on a stubbed SDK whose desk commands answer the vectors of #863 and
// #864, at the vectors' clock, in a window 360 wide; and a run its limit stopped (#866).
const app = join(import.meta.dirname, "../../../apps/usage");
const vectors = join(import.meta.dirname, "../../../specs/bridge/v0/vectors/valid");
const vector = (name: string) =>
  JSON.parse(readFileSync(join(vectors, `${name}.json`), "utf8")).instance;
const words = JSON.parse(readFileSync(join(app, "messages/en.json"), "utf8"));
const { themes } = JSON.parse(readFileSync(join(app, "../theme/app.json"), "utf8")).contributes;
const NOW = new Date("2026-11-05T10:00:00Z");

const themeOf = (scheme: "dark" | "light") =>
  resolveTheme(
    themes,
    { ...DEFAULT_THEME_SETTINGS, scheme },
    { dark: scheme === "dark", highContrast: false, reducedMotion: true },
  );

/** A run its limit stopped, with a prompt long enough to wrap at 360px. */
const STOPPED = {
  ...vector("agents-run-limit").data.run,
  prompt:
    "Review the open changes in the payments service and list every place that retries a charge",
};

/** The SDK the page imports: one context whose desk commands answer the vectors. */
function host(runs: unknown[] = []) {
  const answers = {
    "desk.agents.accounts": vector("agents-accounts-result"),
    "desk.agents.limits": vector("agents-limits-result"),
    "desk.agents.reporter": vector("agents-reporter-plan-result"),
    "desk.agents.runs": { runs },
    "desk.agents.list": { agents: [] },
    usage: Object.fromEntries(
      ["day", "hour", "session", "model", "project"].map((by) => [
        by,
        vector(`agents-usage-${by}-result`),
      ]),
    ),
    words,
    themes: { dark: themeOf("dark"), light: themeOf("light") },
  };
  return `
  const answers = ${JSON.stringify(answers)};
  window.__ran = [];
  const fail = (code) => { throw Object.assign(new Error(code), { code }); };
  const plural = new Intl.PluralRules("en");
  const t = (id, params = {}) => {
    const found = answers.words[id];
    const text = typeof found === "object" ? found[plural.select(Number(params.count))] ?? found.other : found ?? id;
    return text.replace(/\\{(\\w+)\\}/g, (_, name) => String(params[name] ?? ""));
  };

  export function defineUiApp(app) {
    const root = document.documentElement;
    const light = matchMedia("(prefers-color-scheme: light)").matches;
    const theme = answers.themes[light ? "light" : "dark"];
    for (const [name, value] of Object.entries(theme.variables)) root.style.setProperty(name, value);
    root.dataset.scheme = theme.scheme;
    root.dataset.motion = "reduce";
    app.mount({
      appId: "endue.usage",
      instance: "endue.usage",
      messages: { ready: Promise.resolve(), t, language: () => "en", onChange: () => () => {} },
      theme: { get: () => ({ ...theme, reducedMotion: true }) },
      settings: { get: async () => undefined, set: async () => {}, onChange: () => () => {} },
      state: { get: () => undefined, set: () => {} },
      perm: { request: async () => ({ granted: true }) },
      bridge: { call: async () => ({}) },
      events: { subscribe: async () => () => {} },
      commands: {
        on() {},
        async run(id, args = {}) {
          window.__ran.push({ id, args });
          if (id === "desk.agents.usage") return answers.usage[args.groupBy] ?? fail("invalid_params");
          return answers[id] ?? fail("unsupported");
        },
      },
    });
  }
`;
}

async function serve(page: Page, runs: unknown[] = []) {
  await page.clock.setFixedTime(NOW);
  await page.route("**/_desk/app-sdk.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: host(runs) }),
  );
  await page.route("**/usage-fixture/**", (route) => {
    const { pathname } = new URL(route.request().url());
    const name = pathname.slice(pathname.indexOf("/usage-fixture/") + 15);
    return route.fulfill({ path: join(app, "ui", name) });
  });
}

/** Nothing sticks out sideways: not the page, and nothing outside the boxes that scroll on purpose. */
async function fits(page: Page) {
  const cut = await page.evaluate(() => {
    // The sessions' table, the day grid and the accounts (the kit's sidebar is a strip at this
    // width) scroll sideways inside their own box, on purpose, and a heading only a screen reader
    // reads is clipped to nothing. The boxes themselves still fit.
    const box = (el: Element) => el.matches("#sessions, #heat, #accounts");
    const own = (el: Element) =>
      el.closest(".sr-only") !== null ||
      (el.parentElement?.closest("#sessions, #heat, #accounts") ?? null) !== null;
    const all = [document.documentElement, document.body, ...document.querySelectorAll("#main *")];
    const wide = all.filter(
      (el) =>
        !own(el) &&
        !box(el) &&
        el.scrollWidth > el.clientWidth + 1 &&
        getComputedStyle(el).overflowX !== "visible",
    );
    const out = [...document.querySelectorAll("#main *")].filter((el) => {
      const box = el.getBoundingClientRect();
      return !own(el) && box.width > 0 && (box.left < -1 || box.right > innerWidth + 1);
    });
    return [...wide, ...out].map((el) => `${el.tagName}#${el.id}.${el.className}`);
  });
  expect(cut).toEqual([]);
}

for (const scheme of ["dark", "light"] as const) {
  test(`Usage holds at 360px in ${scheme}`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await serve(page);
    const grounds = new Set<string>();
    for (const forcedColors of ["none", "active"] as const) {
      await page.setViewportSize({ width: 360, height: 760 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce", forcedColors });
      await page.goto("/usage-fixture/index.html");
      await expect(page.locator("#main")).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
      grounds.add(await page.evaluate(() => getComputedStyle(document.body).backgroundColor));

      // The accounts, a gauge that reads as its sentence, and the history.
      await expect(page.locator("#accounts button.pick")).toHaveCount(3);
      await expect(page.locator("#accounts")).toContainText("person@example.com");
      const gauge = page.locator('.gauge[data-key$=":five_hour"]');
      await expect(gauge).toHaveAttribute("aria-label", /^23\.5 percent used, resets in 2 hours, /);
      await expect(gauge.locator(".ring .arc")).toHaveAttribute("data-value", "23.5");
      await expect(page.locator("#bars .bar").first()).toBeVisible();
      await expect(page.locator("#sessions tbody tr[data-session]").first()).toBeAttached();
      await fits(page);
      await page.screenshot({ path: info.outputPath(`usage-360-${scheme}-${forcedColors}.png`) });
      await page.locator("#history").screenshot({
        path: info.outputPath(`usage-360-history-${scheme}-${forcedColors}.png`),
      });
    }
    // Under forced colours the arc is still drawn, in the system's text colour.
    const stroke = await page
      .locator('.gauge[data-key$=":five_hour"] .ring .arc')
      .evaluate((el) => getComputedStyle(el).stroke);
    expect(stroke).not.toBe("none");
    expect(grounds.size).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });
}

for (const scheme of ["dark", "light"] as const) {
  test(`a stopped run's row holds at 360px in ${scheme}`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await serve(page, [STOPPED, vector("agents-runs-result").runs[0]]);
    for (const forcedColors of ["none", "active"] as const) {
      await page.setViewportSize({ width: 360, height: 760 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce", forcedColors });
      await page.goto("/usage-fixture/index.html");
      const row = page.locator("#stopped li.stopped");
      await expect(row).toHaveCount(1);
      await expect(row).toContainText("payments service");
      await expect(row.locator(".desk-list-desc")).toHaveText(
        /^Stopped by its limit; resets at \d\d:\d\d$/,
      );
      const remind = row.locator('[data-act="remind"]');
      await expect(remind).toHaveText("Tell me when it resets");
      // The button sits under the words, inside the row.
      const [box, button] = await Promise.all([row.boundingBox(), remind.boundingBox()]);
      expect(button && box && button.x + button.width <= box.x + box.width + 1).toBe(true);
      await fits(page);
      await row.screenshot({ path: info.outputPath(`stopped-360-${scheme}-${forcedColors}.png`) });
    }
    expect(errors).toEqual([]);
  });
}

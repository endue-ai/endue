import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { NOW, RUNS, SINCE } from "../../../apps/fleet/tests/fixtures";
import { DEFAULT_THEME_SETTINGS, resolveTheme } from "../src/theme";

// Fleet's Needs you (#870, ADR 0542): the app's own page on the SDK's test host, its runs in every
// state in the host's index at the fixtures' clock, in a window 360 wide, in both schemes and under
// forced colours: every card shows, nothing sticks out sideways and the words read on their ground.
const repo = join(import.meta.dirname, "../../..");
const app = join(repo, "apps/fleet");
const json = (path: string) => JSON.parse(readFileSync(join(app, path), "utf8"));
const { themes } = JSON.parse(readFileSync(join(repo, "apps/theme/app.json"), "utf8")).contributes;
const manifest = json("app.json");

const themeOf = (scheme: "dark" | "light") => ({
  ...resolveTheme(
    themes,
    { ...DEFAULT_THEME_SETTINGS, scheme },
    { dark: scheme === "dark", highContrast: false, reducedMotion: true },
  ),
  reducedMotion: true,
});

/** What a run's facets ask (ADR 0544), as each source's contract shapes its answer. */
const SOURCES = {
  "endue.usage.left": {
    accounts: [{ windows: [{ label: "5 hours", usedPercent: 64 }] }],
    room: [],
  },
  "endue.ports.list": {
    listeners: [
      { port: 3000, process: "node", pid: 10 },
      { port: 5173, process: "vite", pid: 11 },
    ],
  },
  "endue.traffic.destinations": {
    destinations: [
      { address: "api.example.com", ports: [443], verdict: "usual" },
      { address: "203.0.113.7", ports: [8443], verdict: "new" },
    ],
  },
  "endue.git.state": { files: ["a.ts", "b.ts", "c.ts"], added: 120, removed: 48 },
};

/** The SDK the page imports: the real one, on a test host holding the runs, Fleet's store and words. */
function sdk(sources: Record<string, unknown> = {}) {
  const answers = {
    words: json("messages/en.json"),
    themes: { dark: themeOf("dark"), light: themeOf("light") },
    grants: manifest.permissions,
    commands: manifest.contributes.commands,
    runs: RUNS,
    since: SINCE,
    sources,
  };
  const at = (path: string) => `/@fs${join(repo, path).split("\\").join("/")}`;
  return `
  import * as real from "${at("packages/app-sdk/src/index.ts")}";
  import { createTestHost } from "${at("packages/app-sdk/src/testing/index.ts")}";
  export * from "${at("packages/app-sdk/src/index.ts")}";
  const answers = ${JSON.stringify(answers)};
  const store = new Map([["since", answers.since]]);
  window.__ran = [];
  const desk = ["endue.permissions.review", "endue.permissions.deny", "endue.permissions.cancel-run",
    "endue.terminal.focus", "desk.agents.open", "desk.bar.fleet"];
  const host = createTestHost({
    appId: "desk.fleet",
    messages: { folder: "messages", catalogs: { en: answers.words } },
    grants: answers.grants,
    manifestCommands: answers.commands,
    commands: {
      ...Object.fromEntries(desk.map((id) => [id, (args) => {
        window.__ran.push({ id, args });
        return { ok: true };
      }])),
      ...Object.fromEntries(Object.entries(answers.sources).map(([id, answer]) => [id, () => answer])),
    },
    handlers: {
      "store.get": ({ key }) => (store.has(key) ? { value: store.get(key) } : {}),
      "store.set": ({ key, value }) => { store.set(key, value); return {}; },
      "ui.notify": () => ({ notificationId: "n-1" }),
    },
  });
  for (const run of answers.runs) host.upsert(run);
  // The page wears the scheme as the desk's frame transport would put it on the page.
  const light = matchMedia("(prefers-color-scheme: light)").matches;
  const theme = answers.themes[light ? "light" : "dark"];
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

async function serve(page: Page, sources: Record<string, unknown> = {}) {
  await page.clock.setFixedTime(new Date(NOW));
  await page.route("**/_desk/app-sdk.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: sdk(sources) }),
  );
  await page.route("**/fleet-fixture/**", (route) => {
    const { pathname } = new URL(route.request().url());
    const name = pathname.slice(pathname.indexOf("/fleet-fixture/") + 15);
    return route.fulfill({ path: join(app, name) });
  });
}

/** Nothing sticks out sideways, in the page or the board's shadow, and each text reads on its ground. */
function screenCheck(page: Page, contrast: boolean) {
  return page.evaluate((contrast) => {
    const all: Element[] = [];
    const walk = (root: ParentNode) => {
      for (const el of root.querySelectorAll("*")) {
        all.push(el);
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(document);
    const name = (el: Element) => `${el.tagName}.${el.getAttribute("class") ?? ""}`;
    const cut = all.filter((el) => {
      const box = el.getBoundingClientRect();
      const sideways =
        el.scrollWidth > el.clientWidth + 1 &&
        !["visible", "hidden", "clip"].includes(getComputedStyle(el).overflowX);
      return sideways || (box.width > 0 && (box.left < -1 || box.right > innerWidth + 1));
    });
    const canvas = document.createElement("canvas").getContext("2d", {
      willReadFrequently: true,
    }) as CanvasRenderingContext2D;
    const rgba = (color: string) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0, a = 0] = canvas.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (top: number[], under: number[]) =>
      top.slice(0, 3).map((v, i) => v * (top[3] ?? 1) + (under[i] ?? 0) * (1 - (top[3] ?? 1)));
    const up = (el: Element): Element | null =>
      el.parentElement ?? ((el.getRootNode() as ShadowRoot).host || null);
    const ground = (el: Element | null): number[] => {
      if (!el) return [255, 255, 255];
      const own = rgba(getComputedStyle(el).backgroundColor);
      return (own[3] ?? 0) >= 1 ? own.slice(0, 3) : over(own, ground(up(el)));
    };
    const light = (c: number[]) => {
      const [r, g, b] = c.map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
    };
    const faint = contrast
      ? all
          .filter((el) =>
            [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? "").trim()),
          )
          .filter((el) => el.getBoundingClientRect().width > 0)
          .flatMap((el) => {
            const back = ground(el);
            const ink = over(rgba(getComputedStyle(el).color), back);
            const [a, b] = [light(ink), light(back)].sort((x, y) => y - x);
            const ratio = ((a ?? 0) + 0.05) / ((b ?? 0) + 0.05);
            return ratio < 4.5 ? [`${name(el)} ${ratio.toFixed(2)}`] : [];
          })
      : [];
    return { cut: cut.map(name), faint };
  }, contrast);
}

test("the board passes the screen check in both schemes and holds at 360px", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await serve(page);
  for (const scheme of ["dark", "light"] as const)
    for (const forcedColors of ["none", "active"] as const) {
      await page.setViewportSize({ width: 360, height: 760 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce", forcedColors });
      await page.goto("/fleet-fixture/ui/index.html");
      const board = page.locator("#board desk-universal-view");
      await expect(board).toHaveAttribute("state", "ready");
      await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
      // Needs you, in order, then what runs under the line.
      await expect(board.locator(".attention-list").first().locator(".entry")).toHaveCount(9);
      const first = board.locator('.entry[data-key="w-old"]');
      await expect(first).toContainText("Waiting for your approval: git push");
      await expect(first.locator(".entry-action")).toHaveText(["Review", "Deny"]);
      await expect(board.locator('.entry[data-key="r-busy"]')).toBeVisible();
      expect(await screenCheck(page, forcedColors === "none"), `${scheme} ${forcedColors}`).toEqual(
        {
          cut: [],
          faint: [],
        },
      );
      await page.screenshot({
        path: info.outputPath(`fleet-360-${scheme}-${forcedColors}.png`),
        fullPage: true,
      });
    }
  expect(errors).toEqual([]);
});

test("a card with facets passes the screen check in both schemes", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await serve(page, SOURCES);
  for (const scheme of ["dark", "light"] as const) {
    await page.setViewportSize({ width: 360, height: 760 });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce", forcedColors: "none" });
    await page.goto("/fleet-fixture/ui/index.html");
    const board = page.locator("#board desk-universal-view");
    await expect(board).toHaveAttribute("state", "ready");
    // A running run the desk started, once in view: its limit, ports, destinations and changes.
    const card = board.locator('.entry[data-key="r-busy"]');
    await card.scrollIntoViewIfNeeded();
    await expect(card.locator(".entry-facet-text")).toHaveText([
      "64% of the tightest limit",
      "Listening on 3000 and 5173",
      "2 destinations",
      "1 new",
      "3 files changed, +120 −48",
    ]);
    expect(await screenCheck(page, true), scheme).toEqual({ cut: [], faint: [] });
    await card.screenshot({ path: info.outputPath(`fleet-facets-${scheme}.png`) });
  }
  expect(errors).toEqual([]);
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { macos } from "../../../apps/traffic/tests/fixtures";
import { full, inUse } from "../../../apps/traffic/tests/places-fixtures";
import { DEFAULT_THEME_SETTINGS, resolveTheme } from "../src/theme";

const apps = join(import.meta.dirname, "../../../apps");
const read = (path: string) => readFileSync(join(apps, path), "utf8");
const { themes } = JSON.parse(read("theme/app.json")).contributes;

type Scheme = "dark" | "light";
/** A scheme as the desk resolves it for an app's page, with reduced motion. */
const themeOf = (scheme: Scheme) =>
  resolveTheme(
    themes,
    { ...DEFAULT_THEME_SETTINGS, scheme },
    { dark: scheme === "dark", highContrast: false, reducedMotion: true },
  );

/** The tests' made-up database of places, in the app's folder and in use. */
const bytes = new Map<string, Uint8Array>();
const places = inUse({ bytes }, full());
const [[database, file]] = [...bytes] as [[string, Uint8Array]];

const answers = {
  words: JSON.parse(read("traffic/messages/en.json")),
  themes: { dark: themeOf("dark"), light: themeOf("light") },
  looks: macos.looks,
  processes: macos.processes,
  store: { places },
  database,
  file: Buffer.from(file).toString("base64"),
  sources: {
    "desk.agents.runs": { runs: macos.runs },
    "endue.terminal.sessions": macos.terminals,
  },
};

/** The desk the page talks to: programs that print the fixtures' looks, a store, a folder of one file. */
const host = `
  const answers = ${JSON.stringify(answers)};
  const listeners = new Set();
  const file = Uint8Array.from(atob(answers.file), (c) => c.charCodeAt(0));
  const store = new Map(Object.entries(answers.store));
  let [next, look] = [0, 0];
  const failure = (code) => Object.assign(new Error(code), { code });
  const base64 = (part) => btoa(String.fromCharCode(...part));
  function print(command) {
    if (command.endsWith("/ps")) return answers.processes;
    const text = answers.looks[Math.min(look, answers.looks.length - 1)];
    look += 1;
    return text;
  }
  async function call(method, params) {
    if (method === "proc.spawn") {
      const procId = "p" + ++next;
      const data = print(params.command);
      queueMicrotask(() => {
        for (const fn of listeners) {
          fn({ event: "proc.output", data: { procId, stream: "stdout", encoding: "utf8", data } });
          fn({ event: "proc.exit", data: { procId, code: 0 } });
        }
      });
      return { procId, pid: 4000 + next };
    }
    if (method === "store.get") return store.has(params.key) ? { value: store.get(params.key) } : {};
    if (method === "store.set") return void store.set(params.key, params.value);
    if (method === "fs.read" && params.path === answers.database) {
      const from = params.offset ?? 0;
      const part = file.subarray(from, params.length === undefined ? file.length : from + params.length);
      return { content: base64(part), encoding: "base64", size: file.length };
    }
    if (method === "fs.read" || method === "fs.list") throw failure("not_found");
    if (method === "fs.write" || method === "fs.mkdir") return {};
    if (method === "perm.request") return { granted: true };
    throw failure("unsupported");
  }
  export function defineUiApp(app) {
    const root = document.documentElement;
    const light = matchMedia("(prefers-color-scheme: light)").matches;
    const theme = answers.themes[light ? "light" : "dark"];
    for (const [name, value] of Object.entries(theme.variables)) root.style.setProperty(name, value);
    root.dataset.scheme = theme.scheme;
    root.dataset.motion = theme.reducedMotion ? "reduce" : "full";
    const words = (id, count) => {
      const found = answers.words[id] ?? id;
      return typeof found === "string" ? found : (count === 1 && found.one) || found.other;
    };
    app.mount({
      messages: {
        ready: Promise.resolve(),
        t: (id, params = {}) => words(id, params.count).replace(/\\{(\\w+)\\}/g, (_, name) => params[name] ?? ""),
        language: () => "en",
        onChange: () => () => {},
      },
      settings: { get: async () => undefined, set: async () => {}, onChange: () => () => {} },
      commands: { on() {}, run: async (id) => answers.sources[id] },
      log: { write: async () => {} },
      surface: { show() {}, onUnload() {}, restored: undefined },
      bridge: {
        onEvent: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
        call,
      },
    });
  }
`;

/**
 * The app's own page on macOS, with WebGPU and WebGL2 withheld so the flat map draws (the headless
 * shell's GPU is not relied on), and every animation frame counted.
 */
async function open(page: Page, scheme: Scheme, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "userAgentData", { value: { platform: "macOS" } });
    Object.defineProperty(navigator, "gpu", { value: undefined });
    const context = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      kind: string,
      ...more
    ) {
      return kind === "2d" ? context.call(this, kind, ...more) : null;
    } as typeof context;
    const frame = window.requestAnimationFrame.bind(window);
    const seen = window as unknown as { frames: number };
    seen.frames = 0;
    window.requestAnimationFrame = (draw) => {
      seen.frames += 1;
      return frame(draw);
    };
  });
  await page.route("**/_desk/app-sdk.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: host }),
  );
  const serve = (at: string, folder: string) =>
    page.route(`**${at}**`, (route) => {
      const { pathname } = new URL(route.request().url());
      return route.fulfill({ path: join(apps, folder, pathname.slice(at.length)) });
    });
  await serve("/traffic-fixture/", "traffic");
  await serve("/endue.owners/lib/", "owners/lib");
  await page.goto("/traffic-fixture/ui/index.html");
  await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
  await expect(page.locator("#places .traffic-row").first()).toBeVisible();
}

/** Nothing scrolls sideways, and no group of controls has two filled buttons. */
async function holds(page: Page, width: number) {
  // Nothing is cut off at the window's edge either.
  const cut = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("body *")]
      .filter((el) => el.checkVisibility())
      .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5)
      .map(
        (el) =>
          `${el.tagName.toLowerCase()}#${el.id}.${el.className}: ${el.getBoundingClientRect().right}`,
      ),
  );
  expect(cut).toEqual([]);
  const wider = await page.evaluate(() =>
    ["html", "body", "main", "#lists", ".stage", "#globe-box", "#list-box", "#detail"]
      .map((name) => [name, document.querySelector(name)] as const)
      .filter(([, el]) => el && el.scrollWidth > el.clientWidth)
      .map(([name, el]) => `${name}: ${el?.scrollWidth} > ${el?.clientWidth}`),
  );
  expect(wider).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
  for (const group of await page.locator("#home, #scrubber, .list-bar, #detail").all())
    expect(await group.locator(".desk-btn-primary").count()).toBeLessThanOrEqual(1);
}

const frames = (page: Page) =>
  page.evaluate(() => (window as unknown as { frames: number }).frames);

for (const scheme of ["dark", "light"] as const) {
  test(`Traffic holds at 360px with the list under the globe in ${scheme}`, async ({
    page,
  }, info) => {
    const shot = (name: string) =>
      page.screenshot({ path: info.outputPath(`${name}-${scheme}.png`), fullPage: true });
    await open(page, scheme, { width: 360, height: 800 });
    const [globe, list] = [page.locator("#globe-box"), page.locator("#list-box")];

    // The flat map draws, says so in About, and puts something on its canvas.
    await expect(page.locator("#drawn")).toHaveText(
      "WebGPU and WebGL2 are not here, so a flat map is drawn on a 2D canvas.",
    );
    const inked = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>("#globe-box canvas");
      const data = canvas?.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data;
      return data ? data.some((value, at) => at % 4 === 3 && value > 0) : false;
    });
    expect(inked).toBe(true);

    // The list stands under the globe, and says each destination in words.
    const [above, below] = [await globe.boundingBox(), await list.boundingBox()];
    expect(above && below && below.y >= above.y + above.height).toBe(true);
    await expect(page.locator("#places .traffic-row").first()).toContainText(/Around .+, /);
    await holds(page, 360);
    await shot("globe-list-360");

    // Reduced motion: Follow is off, and once the fixtures' three looks have come and gone, a look that
    // changes nothing asks for no frame.
    await expect(page.getByRole("button", { name: "Follow" })).toBeDisabled();
    await page.waitForTimeout(8_000);
    const resting = await frames(page);
    await page.waitForTimeout(3_000);
    expect(await frames(page)).toBe(resting);

    // A destination's detail holds at 360px too.
    await page.locator("#places .traffic-open").first().click();
    await expect(page.locator("#detail")).toBeVisible();
    await expect(page.locator("#detail-caveat")).toContainText("database's answer");
    await holds(page, 360);
    await shot("detail-360");
  });
}

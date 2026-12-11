import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { macos } from "../../../apps/owners/tests/fixtures.js";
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

/** More of a Mac than the owners' fixture holds: one listener of each owner kind, in more projects. */
const MORE: Array<
  [
    pid: number,
    ppid: number,
    tty: string,
    started: string,
    rss: number,
    bind: string,
    folder: string,
    command: string,
  ]
> = [
  [
    605,
    602,
    "??",
    "Sun Nov 29 08:58:30 2026",
    148480,
    "127.0.0.1:4100",
    "/work/app",
    "node api.js --watch",
  ],
  [
    740,
    510,
    "??",
    "Sun Nov 29 08:00:09 2026",
    92160,
    "127.0.0.1:17321",
    "/",
    "/Applications/endue.app/Contents/Frameworks/helper",
  ],
  [
    741,
    702,
    "ttys000",
    "Sun Nov 29 08:44:00 2026",
    71680,
    "127.0.0.1:8787",
    "/work/worker",
    "node wrangler dev",
  ],
  [
    742,
    702,
    "ttys000",
    "Wed Nov 25 11:20:00 2026",
    220160,
    "127.0.0.1:5432",
    "/work/shop",
    "postgres -D data",
  ],
  [743, 1, "??", "Wed Nov 25 09:29:00 2026", 18432, "*:49152", "/", "/usr/libexec/rapportd"],
  [
    744,
    1,
    "??",
    "Thu Nov 12 10:00:00 2026",
    310272,
    "127.0.0.1:9229",
    "/work/site",
    "node --inspect build.js",
  ],
  [
    745,
    1,
    "??",
    "Fri Nov 27 18:30:00 2026",
    655360,
    "*:4321",
    "/work/site",
    "node astro dev --host",
  ],
  [
    746,
    745,
    "??",
    "Fri Nov 27 18:30:04 2026",
    40960,
    "127.0.0.1:24678",
    "/work/site",
    "node esbuild --service=0.24.0 --ping",
  ],
];
const PROJECTS = { worker: "main", shop: "fix/checkout", site: "main" };
const lines = (write: (one: (typeof MORE)[number]) => string) => MORE.map(write).join("");

const answers = {
  words: JSON.parse(read("ports/messages/en.json")),
  themes: { dark: themeOf("dark"), light: themeOf("light") },
  processes:
    macos.processes +
    lines(
      ([pid, ppid, tty, started, rss, , , command]) =>
        `${pid} ${ppid} ${pid} 0 ${tty} person ${started} 0.4 ${rss} ${command}\n`,
    ),
  listeners: macos.listeners + lines(([pid, , , , , bind]) => `p${pid}\nf3\ntIPv4\nn${bind}\n`),
  folders:
    macos.folders + lines(([pid, , , , , , folder]) => `p${pid}\nfcwd\nn/Users/person${folder}\n`),
  git: {
    ...macos.git,
    ...Object.fromEntries(
      Object.entries(PROJECTS).map(([name, branch]) => {
        const root = `/Users/person/work/${name}`;
        return [root, `${root}\n${root}/.git\n${root}/.git\n${branch}\n`];
      }),
    ),
  } as Record<string, string>,
  tools: macos.tools,
  sources: {
    "desk.agents.runs": { runs: macos.feeds.runs },
    "endue.terminal.sessions": macos.feeds.terminals,
    "endue.docker-studio.containers": macos.feeds.containers,
  },
};

/** The desk the page talks to: a bridge whose programs and commands answer the above. */
const host = `
  const answers = ${JSON.stringify(answers)};
  const listeners = new Set();
  let next = 0;
  function print(command, args) {
    if (command === "/bin/ps") return answers.processes;
    if (command === "/usr/bin/xcode-select") return answers.tools;
    if (command === "/usr/bin/git") return answers.git[args[1]] ?? "";
    return args.includes("cwd") ? answers.folders : answers.listeners;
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
      state: { get() {}, set() {} },
      surface: { show() {}, onUnload() {}, restored: undefined },
      theme: { on: () => () => {} },
      bridge: {
        onEvent: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
        async call(method, { command, args }) {
          if (method !== "proc.spawn") throw Object.assign(new Error(method), { code: "unsupported" });
          const procId = "p" + ++next;
          const data = print(command, args);
          queueMicrotask(() => {
            for (const fn of listeners) {
              fn({ event: "proc.output", data: { procId, stream: "stdout", encoding: "utf8", data } });
              fn({ event: "proc.exit", data: { procId, code: data ? 0 : 1 } });
            }
          });
          return { procId };
        },
      },
    });
  }
`;

/** The app's own page and the library it reads, on macOS whatever this runs on, at the fixture's hour. */
async function open(page: Page, scheme: Scheme, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
  await page.clock.setFixedTime(new Date("2026-11-29T09:00:00"));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "userAgentData", { value: { platform: "macOS" } });
  });
  await page.route("**/_desk/app-sdk.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: host }),
  );
  const serve = (at: string, folder: string) =>
    page.route(`**${at}*`, (route) => {
      const { pathname } = new URL(route.request().url());
      return route.fulfill({ path: join(apps, folder, pathname.slice(at.length)) });
    });
  await serve("/ports-fixture/", "ports/ui");
  await serve("/endue.owners/lib/", "owners/lib");
  await page.goto("/ports-fixture/index.html");
  await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
  await expect(page.locator("#count")).toHaveText("15 ports");
}

/** Nothing scrolls sideways, and no group of controls has two filled buttons. */
async function holds(page: Page, width: number) {
  const wider = await page.evaluate(() =>
    ["html", "body", "#tools", "#board", "#radar", "#list", "#rows", "#detail"]
      .map((name) => [name, document.querySelector(name)] as const)
      .filter(([, el]) => el && el.scrollWidth > el.clientWidth)
      .map(([name, el]) => `${name}: ${el?.scrollWidth} > ${el?.clientWidth}`),
  );
  expect(wider).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
  for (const group of await page.locator("#tools, #state, #notes, #detail").all())
    expect(await group.locator(".desk-btn-primary").count()).toBeLessThanOrEqual(1);
}

for (const scheme of ["dark", "light"] as const) {
  test(`Ports shows the radar, the list and a detail at 360px in ${scheme}`, async ({
    page,
  }, info) => {
    const shot = (name: string) =>
      page.screenshot({ path: info.outputPath(`${name}-${scheme}.png`) });
    await open(page, scheme, { width: 360, height: 720 });
    const [canvas, detail, rows] = ["canvas", "#detail", "#rows"].map((at) => page.locator(at));
    if (!canvas || !detail || !rows) throw new Error("no locators");

    // The radar, and a mark's detail by keyboard.
    await expect(canvas).toBeInViewport({ ratio: 0.9 });
    await holds(page, 360);
    await shot("radar-360");
    await canvas.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowUp");
    const said = await page.locator("#said").textContent();
    expect(said).toMatch(/^Port \d+, /);
    await page.keyboard.press("Enter");
    await expect(detail).toBeVisible();
    await expect(detail.getByRole("heading").first()).toHaveText(/^Port \d+$/);
    await holds(page, 360);
    await page.keyboard.press("Escape");
    await expect(detail).toBeHidden();
    await expect(canvas).toBeFocused();

    // The list, and a row's detail by a press.
    await page.getByRole("button", { name: "List" }).click();
    await expect(rows.getByRole("row")).toHaveCount(15);
    await holds(page, 360);
    await shot("list-360");
    await rows.getByRole("row", { name: /^Port 3000, / }).click();
    await expect(detail).toContainText("Your network");
    await expect(detail.locator(".desk-callout")).toBeVisible();
    await holds(page, 360);
    await shot("detail-360");

    // The same in a wide window: the detail stands beside either view.
    await page.setViewportSize({ width: 1100, height: 720 });
    await expect(rows).toBeVisible();
    await expect(detail).toBeInViewport({ ratio: 0.9 });
    await holds(page, 1100);
    await shot("list-detail-1100");
    await page.keyboard.press("Escape");
    await expect(detail).toBeHidden();
    await holds(page, 1100);
    await shot("list-1100");
    await page.getByRole("button", { name: "Radar" }).click();
    await expect(canvas).toBeVisible();
    await holds(page, 1100);
    await shot("radar-1100");
  });
}

for (const scheme of ["dark", "light"] as const) {
  test(`the stop review holds at 360px with one filled button in ${scheme}`, async ({
    page,
  }, info) => {
    await open(page, scheme, { width: 360, height: 720 });
    await page.getByRole("button", { name: "List" }).click();
    await page
      .locator("#rows")
      .getByRole("row", { name: /^Port 4321, / })
      .click();
    await page.locator("#detail").getByRole("button", { name: "Stop…" }).click();
    const review = page.getByRole("dialog");
    await expect(review).toBeVisible();
    await review.getByRole("checkbox").check();
    await expect(review).toContainText("746");
    await expect(review).toContainText("24678");
    const wider = await page.evaluate(() =>
      ["html", "body", "#stop", "#stop ul"]
        .map((name) => [name, document.querySelector(name)] as const)
        .filter(([, el]) => el && el.scrollWidth > el.clientWidth)
        .map(([name, el]) => `${name}: ${el?.scrollWidth} > ${el?.clientWidth}`),
    );
    expect(wider).toEqual([]);
    const filled = review.locator(".desk-btn-primary:visible, .desk-btn-danger:visible");
    await expect(filled).toHaveCount(1);
    await expect(filled).toHaveText("Stop");
    await expect(review.getByRole("button", { name: "Force stop" })).toHaveCount(0);
    await page.screenshot({ path: info.outputPath(`stop-review-360-${scheme}.png`) });
    await review.getByRole("button", { name: "Cancel" }).click();
    await expect(review).toBeHidden();
  });
}

for (const scheme of ["dark", "light"] as const) {
  test(`the watches and the sweep hold at 360px in ${scheme}`, async ({ page }, info) => {
    await open(page, scheme, { width: 360, height: 720 });
    /** The names of whatever scrolls sideways. */
    const wider = (names: string[]) =>
      page.evaluate(
        (all) =>
          all
            .map((name) => [name, document.querySelector(name)] as const)
            .filter(([, el]) => el && el.scrollWidth > el.clientWidth)
            .map(([name, el]) => `${name}: ${el?.scrollWidth} > ${el?.clientWidth}`),
        names,
      );

    await page.getByRole("button", { name: "Watches" }).click();
    const watches = page.locator("#watches");
    await expect(watches.getByRole("switch")).toHaveCount(3);
    await watches.getByRole("switch").first().check();
    await expect(watches.getByRole("switch").first()).toBeChecked();
    expect(await wider(["html", "body", "#board", "#watches", "#watches ul"])).toEqual([]);
    await page.screenshot({ path: info.outputPath(`watches-360-${scheme}.png`) });

    await page.getByRole("button", { name: "Sweep…" }).click();
    const sweep = page.getByRole("dialog");
    await expect(sweep).toBeVisible();
    const boxes = sweep.getByRole("checkbox");
    expect(await boxes.count()).toBeGreaterThan(1);
    for (const box of await boxes.all()) await expect(box).not.toBeChecked();
    await boxes.first().check();
    await expect(sweep).toContainText("Checked:");
    expect(await wider(["html", "body", "#sweep", "#sweep ul"])).toEqual([]);
    const filled = sweep.locator(".desk-btn-primary:visible, .desk-btn-danger:visible");
    await expect(filled).toHaveCount(1);
    await expect(filled).toHaveText("Stop");
    await page.screenshot({ path: info.outputPath(`sweep-360-${scheme}.png`) });
    await sweep.getByRole("button", { name: "Cancel" }).click();
    await expect(sweep).toBeHidden();
  });
}

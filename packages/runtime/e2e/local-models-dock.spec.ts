import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { DEFAULT_THEME_SETTINGS, resolveTheme } from "../src/theme";

// The dock (ADR 0531): the app's own page on a stubbed SDK, as the further window whose key
// dock.json names, its bridge answering a made-up Ollama with as many loaded models as a test asks.
const app = join(import.meta.dirname, "../../../apps/local-models");
const fixture = (name: string) => readFileSync(join(app, "tests/fixtures/live", name), "utf8");
const catalogs = {
  en: JSON.parse(readFileSync(join(app, "messages/en.json"), "utf8")),
  ko: JSON.parse(readFileSync(join(app, "messages/ko.json"), "utf8")),
};
const { themes } = JSON.parse(readFileSync(join(app, "../theme/app.json"), "utf8")).contributes;
const APP = "endue.local-models";
const DOCK = `${APP}@2`;

const themeOf = (scheme: "dark" | "light") =>
  resolveTheme(
    themes,
    { ...DEFAULT_THEME_SETTINGS, scheme },
    { dark: scheme === "dark", highContrast: false, reducedMotion: true },
  );

/** `count` loaded models, the first with a long name that has to wrap. */
function loaded(count: number) {
  const [chat] = JSON.parse(fixture("ollama-ps.json")).models;
  return Array.from({ length: count }, (_, i) => {
    const name = i === 0 ? "sample-coder-instruct-preview:32b" : `sample-chat-${i}:8b`;
    return { ...chat, name, model: name, digest: String(i).repeat(64) };
  });
}

/** The desk the dock talks to: its window key, dock.json naming it, and the made-up computer. */
function host(count: number, lang: "en" | "ko") {
  const models = loaded(count);
  const answers = {
    servers: {
      11434: {
        "/api/version": { version: "0.0.0" },
        "/api/tags": { models },
        "/api/ps": { models },
        "/api/show": { capabilities: ["completion"], model_info: {} },
      },
    },
    programs: {
      sysctl: "34359738368\n1\n",
      "/bin/ps": fixture("ps.txt"),
      "/usr/sbin/lsof": "",
      "/usr/sbin/sysctl": fixture("sysctl.txt"),
    },
    files: { "~/.endue/local-models/dock.json": JSON.stringify({ instance: DOCK }) },
    words: catalogs[lang],
    lang,
    themes: { dark: themeOf("dark"), light: themeOf("light") },
  };
  return `
  const answers = ${JSON.stringify(answers)};
  const listeners = new Set();
  const emit = (event, data) => { for (const fn of [...listeners]) fn({ event, data }); };
  const fail = (code) => { throw Object.assign(new Error(code), { code }); };
  const sockets = new Map();
  let next = 0;
  window.__ran = [];

  function respond(socketId, text) {
    const { port } = sockets.get(socketId);
    const path = new URL(text.split(" ")[1], "http://server").pathname;
    const found = answers.servers[port][path];
    const body = typeof found === "string" ? found : JSON.stringify(found ?? {});
    const head = "HTTP/1.1 " + (found ? "200 OK" : "404 Not Found") +
      "\\r\\ncontent-length: " + new TextEncoder().encode(body).length + "\\r\\n\\r\\n";
    emit("net.data", { socketId, data: btoa(head + body) });
    emit("net.closed", { socketId });
  }

  const methods = {
    "net.connect": ({ port }) => {
      if (!answers.servers[port]) fail("io_error");
      const socketId = "s" + ++next;
      sockets.set(socketId, { port });
      return { socketId };
    },
    "net.send": ({ socketId, data }) => {
      const text = atob(data);
      queueMicrotask(() => respond(socketId, text));
      return {};
    },
    "net.close": () => ({}),
    "proc.spawn": ({ command, args }) => {
      const procId = "p" + ++next;
      const data = answers.programs[[command, ...args].join(" ")] ?? answers.programs[command];
      if (data === undefined) fail("not_found");
      queueMicrotask(() => {
        if (data) emit("proc.output", { procId, stream: "stdout", encoding: "utf8", data });
        emit("proc.exit", { procId, code: data ? 0 : 1 });
      });
      return { procId, pid: 4242 };
    },
    "proc.kill": () => ({}),
    "fs.read": ({ path }) => path in answers.files ? { content: answers.files[path] } : fail("not_found"),
    "fs.list": () => fail("not_found"),
    "fs.write": () => ({}),
    "store.get": () => ({}),
    "store.set": () => ({}),
  };

  export function defineUiApp(app) {
    const root = document.documentElement;
    const light = matchMedia("(prefers-color-scheme: light)").matches;
    const theme = answers.themes[light ? "light" : "dark"];
    for (const [name, value] of Object.entries(theme.variables)) root.style.setProperty(name, value);
    root.dataset.scheme = theme.scheme;
    root.dataset.motion = theme.reducedMotion ? "reduce" : "full";
    root.lang = answers.lang;
    app.mount({
      appId: "${APP}",
      instance: "${DOCK}",
      messages: {
        ready: Promise.resolve(),
        t: (id, params = {}) =>
          (answers.words[id]?.other ?? answers.words[id] ?? id).replace(/\\{(\\w+)\\}/g, (_, name) => params[name] ?? ""),
        language: () => answers.lang,
        onChange: () => () => {},
      },
      settings: { get: async () => undefined, onChange: () => () => {} },
      commands: {
        on() {},
        run: async (name, args) => { window.__ran.push({ name, args }); return undefined; },
      },
      bridge: {
        onEvent: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
        call: async (method, params = {}) => (methods[method] ?? (() => fail("unsupported")))(params),
      },
    });
  }
`;
}

/** Serve the dock with `count` loaded models in `lang`, on macOS whatever this runs on. */
async function serve(page: Page, count: number, lang: "en" | "ko") {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "userAgentData", { value: { platform: "macOS" } });
  });
  await page.route("**/_desk/app-sdk.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: host(count, lang) }),
  );
  await page.route("**/local-models-fixture/**", (route) => {
    const { pathname } = new URL(route.request().url());
    const name = pathname.slice(pathname.indexOf("/local-models-fixture/") + 22);
    return route.fulfill({ path: join(app, "ui", name) });
  });
}

/** Nothing sticks out sideways or is cut off: not the page, and not a row or a part of one. */
async function fits(page: Page) {
  const cut = await page.evaluate(() =>
    [
      document.documentElement,
      document.body,
      ...document.querySelectorAll(".lm-dock-row, .lm-dock-row *"),
    ]
      .filter(
        (el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "visible",
      )
      .concat(
        [...document.querySelectorAll(".lm-dock-row *")].filter((el) => {
          const box = el.getBoundingClientRect();
          return box.width > 0 && (box.left < -1 || box.right > innerWidth + 1);
        }),
      )
      .map((el) => `${el.className || el.tagName}`),
  );
  expect(cut).toEqual([]);
}

/** The size the dock last asked its window to take, once it has asked. */
async function asked(page: Page) {
  const last = () =>
    page.evaluate(
      () =>
        (window as unknown as { __ran: { name: string; args: Record<string, unknown> }[] }).__ran
          .filter((r) => r.name === "desk.windows.resize")
          .at(-1)?.args,
    );
  await expect.poll(last).toMatchObject({ window: DOCK, w: 300 });
  return (await last()) as { w: number; h: number };
}

/** The page inside a window that large: the desk draws a border of 1 and a 36 tall title bar. */
const pageOf = (frame: { w: number; h: number }) => ({ width: frame.w - 2, height: frame.h - 38 });

const rows = (page: Page) => page.locator(".lm-dock-row");
const list = (page: Page) => page.locator(".lm-dock-rows");
const scrolls = (page: Page) => list(page).evaluate((el) => el.scrollHeight > el.clientHeight + 1);

for (const lang of ["en", "ko"] as const) {
  test(`the dock holds at the desk's smallest window and at its size for one row, ${lang}`, async ({
    page,
  }, info) => {
    await serve(page, 1, lang);
    const grounds = new Set<string>();
    for (const scheme of ["dark", "light"] as const) {
      // The desk's smallest window, 240 by 160.
      await page.setViewportSize(pageOf({ w: 240, h: 160 }));
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.goto("/local-models-fixture/index.html");
      await expect(page.locator("body")).toHaveClass(/lm-dock-page/);
      await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
      grounds.add(await page.evaluate(() => getComputedStyle(document.body).backgroundColor));
      await expect(rows(page)).toHaveCount(1);
      const row = rows(page).first();
      await expect(row.locator(".lm-dock-name")).toHaveText(/Sample Coder Instruct Preview/);
      await expect(row.locator("[data-reading='memory']")).toHaveAttribute("data-value", /\d/);
      await fits(page);
      const unload = row.getByRole("button", { name: catalogs[lang]["dock.unload"] });
      await unload.scrollIntoViewIfNeeded();
      await expect(unload).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath(`dock-smallest-${lang}-${scheme}.png`) });

      // The size it asks for with one row: the whole row shows and nothing scrolls.
      await page.setViewportSize({ width: 298, height: 600 });
      await page.reload();
      await expect(rows(page)).toHaveCount(1);
      const frame = await asked(page);
      expect(frame.h).toBeGreaterThanOrEqual(160);
      await page.setViewportSize(pageOf(frame));
      await fits(page);
      await expect(row).toBeInViewport({ ratio: 1 });
      expect(await scrolls(page)).toBe(false);
      await page.screenshot({ path: info.outputPath(`dock-1-${lang}-${scheme}.png`) });
    }
    expect(grounds.size).toBe(2);
  });

  test(`five models show whole and a sixth scrolls, ${lang}`, async ({ page }, info) => {
    for (const scheme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.setViewportSize({ width: 298, height: 900 });
      await serve(page, 5, lang);
      await page.goto("/local-models-fixture/index.html");
      await expect(rows(page)).toHaveCount(5);
      const five = await asked(page);
      await page.setViewportSize(pageOf(five));
      await fits(page);
      expect(await scrolls(page)).toBe(false);
      for (const row of await rows(page).all()) await expect(row).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: info.outputPath(`dock-5-${lang}-${scheme}.png`) });

      await page.unrouteAll({ behavior: "wait" });
      await page.setViewportSize({ width: 298, height: 900 });
      await serve(page, 6, lang);
      await page.goto("/local-models-fixture/index.html");
      await expect(rows(page)).toHaveCount(6);
      // The window stays at five rows' height; the list scrolls, the page does not.
      const six = await asked(page);
      expect(six.h).toBe(five.h);
      await page.setViewportSize(pageOf(six));
      await fits(page);
      expect(await scrolls(page)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(
        true,
      );
      const sixth = rows(page).nth(5);
      await sixth.scrollIntoViewIfNeeded();
      // Whole but for a fraction of a pixel, which rows of fractional heights leave at the end.
      await expect(sixth).toBeInViewport({ ratio: 0.99 });
      await page.screenshot({ path: info.outputPath(`dock-6-${lang}-${scheme}.png`) });
      await page.unrouteAll({ behavior: "wait" });
    }
  });
}

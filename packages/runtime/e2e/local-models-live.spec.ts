import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { ggufBytes, modelMeta } from "../../../plugins/local-models/dev/gguf-write.mjs";
import { DEFAULT_THEME_SETTINGS, resolveTheme } from "../src/theme";

const plugin = join(import.meta.dirname, "../../../plugins/local-models");
const fixture = (name: string) => readFileSync(join(plugin, "tests/fixtures/live", name), "utf8");
const catalog = JSON.parse(readFileSync(join(plugin, "messages/en.json"), "utf8"));
const { themes } = JSON.parse(
  readFileSync(join(plugin, "../theme/plugin.json"), "utf8"),
).contributes;

/** A scheme as the desk resolves it for a plugin's page, with reduced motion. */
const themeOf = (scheme: "dark" | "light") =>
  resolveTheme(
    themes,
    { ...DEFAULT_THEME_SETTINGS, scheme },
    { dark: scheme === "dark", highContrast: false, reducedMotion: true },
  );

const ALIAS = "Sample-Coder-7B-Q4_K_M";
const LLAMA_MODEL = {
  id: "sample-8b-instruct-Q4_K_M.gguf",
  object: "model",
  meta: { n_params: 8_000_000_000, size: 4_900_000_000, n_ctx_train: 131072 },
};
const ollamaModels = JSON.parse(fixture("ollama-ps.json")).models;
const llama = (id: string) => ({
  "/health": { status: "ok" },
  "/props": fixture("llama-props.json"),
  "/slots": fixture("llama-slots.json"),
  "/metrics": fixture("llama-metrics.txt"),
  "/v1/models": { object: "list", data: [{ ...LLAMA_MODEL, id }] },
});

/** What the made-up servers and programs answer: the committed answers, and nothing of this computer. */
const answers = {
  servers: {
    11434: {
      "/api/version": { version: "0.0.0" },
      "/api/tags": { models: ollamaModels },
      "/api/ps": fixture("ollama-ps.json"),
      "/api/show": { capabilities: ["completion"], model_info: {} },
    },
    8080: llama(LLAMA_MODEL.id),
    39281: llama(ALIAS),
  },
  programs: {
    sysctl: "25769803776\n1\n",
    "/bin/ps": fixture("ps.txt"),
    "/usr/sbin/lsof": fixture("lsof.txt"),
    // Ollama runs as another person here, so lsof lists nothing on its port.
    "/usr/sbin/lsof -nP -iTCP:11434 -sTCP:LISTEN -Fpn": "",
    "/usr/sbin/sysctl": fixture("sysctl.txt"),
    "/usr/sbin/ioreg": fixture("ioreg.txt"),
    "/usr/bin/pmset -g batt": fixture("pmset-batt.txt"),
    "/usr/bin/pmset -g therm": fixture("pmset-therm.txt"),
  },
  gguf: ggufBytes(
    modelMeta({
      arch: "sample",
      name: "Sample Coder",
      sizeLabel: "7B",
      fileType: 15,
      ctx: 32768,
      layers: 28,
      embd: 3584,
      heads: 28,
      kvHeads: 4,
      vocab: 50,
    }),
  ).toString("base64"),
  file: `${ALIAS}.gguf`,
  words: catalog,
  themes: { dark: themeOf("dark"), light: themeOf("light") },
};

/** The desk the page talks to: one bridge whose sockets, programs and files answer the above. */
const host = `
  const answers = ${JSON.stringify(answers)};
  const listeners = new Set();
  const emit = (event, data) => { for (const fn of [...listeners]) fn({ event, data }); };
  const fail = (code) => { throw Object.assign(new Error(code), { code }); };
  const sockets = new Map();
  const running = new Set();
  let next = 0;

  // A server's answer goes on while it is looked at: each look finds its busy slot 40 tokens further.
  const looks = {};
  const slots = (text, port) => JSON.parse(text).map((slot) => {
    if (!slot.is_processing) return slot;
    looks[port] = (looks[port] ?? 0) + 1;
    const written = 40 * looks[port];
    const [token] = slot.next_token;
    const decoded = token.n_decoded + written;
    return {
      ...slot,
      n_prompt_tokens: slot.n_prompt_tokens + written,
      next_token: [{ ...token, n_decoded: decoded }],
    };
  });

  function respond(socketId, text) {
    const { port } = sockets.get(socketId);
    const path = new URL(text.split(" ")[1], "http://server").pathname;
    const answer = answers.servers[port][path];
    const found = path === "/slots" ? slots(answer, port) : answer;
    const body = typeof found === "string" ? found : JSON.stringify(found ?? {});
    const head = "HTTP/1.1 " + (found ? "200 OK" : "404 Not Found") +
      "\\r\\ncontent-length: " + new TextEncoder().encode(body).length + "\\r\\n\\r\\n";
    emit("net.data", { socketId, data: btoa(head + body) });
    emit("net.closed", { socketId });
  }

  const methods = {
    "net.connect": ({ port }) => {
      if (!answers.servers[port] || (port === 39281 && !running.size)) fail("io_error");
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
      if (command === "llama-server") {
        running.add(procId);
        return { procId, pid: 4242 };
      }
      const data = answers.programs[[command, ...args].join(" ")] ?? answers.programs[command];
      if (data === undefined) fail("not_found");
      queueMicrotask(() => {
        if (data) emit("proc.output", { procId, stream: "stdout", encoding: "utf8", data });
        emit("proc.exit", { procId, code: data ? 0 : 1 });
      });
      return { procId, pid: 4242 };
    },
    "proc.kill": () => ({}),
    "fs.list": ({ path }) => path.endsWith("/models")
      ? { entries: [{ name: answers.file, kind: "file", size: 4683073536 }] }
      : fail("not_found"),
    "fs.read": ({ path, offset = 0, length }) => {
      if (!path.endsWith(answers.file)) fail("not_found");
      const bytes = atob(answers.gguf);
      const end = length === undefined ? bytes.length : offset + length;
      return { content: btoa(bytes.slice(offset, end)), encoding: "base64", size: 4683073536 };
    },
    "fs.write": () => ({}),
    "store.get": () => ({}),
    "store.set": () => ({}),
  };

  export function defineUiPlugin(plugin) {
    const root = document.documentElement;
    const light = matchMedia("(prefers-color-scheme: light)").matches;
    const theme = answers.themes[light ? "light" : "dark"];
    for (const [name, value] of Object.entries(theme.variables)) root.style.setProperty(name, value);
    root.dataset.scheme = theme.scheme;
    root.dataset.motion = theme.reducedMotion ? "reduce" : "full";
    plugin.mount({
      messages: {
        ready: Promise.resolve(),
        t: (id, params = {}) =>
          (answers.words[id]?.other ?? answers.words[id] ?? id).replace(/\\{(\\w+)\\}/g, (_, name) => params[name] ?? ""),
        language: () => "en",
        onChange: () => () => {},
      },
      settings: { get: async () => undefined, onChange: () => () => {} },
      commands: { on() {} },
      bridge: {
        onEvent: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
        call: async (method, params = {}) => (methods[method] ?? (() => fail("unsupported")))(params),
      },
    });
  }
`;

/** Serve the page and its desk, on macOS whatever this runs on. */
async function serve(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "userAgentData", { value: { platform: "macOS" } });
  });
  await page.route("**/_desk/plugin-sdk.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: host }),
  );
  await page.route("**/local-models-fixture/**", (route) => {
    const { pathname } = new URL(route.request().url());
    const name = pathname.slice(pathname.indexOf("/local-models-fixture/") + 22);
    return route.fulfill({ path: join(plugin, "ui", name) });
  });
}

/** Nothing scrolls sideways: not the document, and not the page inside it, which scrolls on its own. */
async function fits(page: Page) {
  const wider = await page.evaluate(() =>
    [document.documentElement, document.body, ...document.querySelectorAll(".lm-page")]
      .filter((el) => el.scrollWidth > el.clientWidth)
      .map((el) => `${el.className || el.tagName}: ${el.scrollWidth} > ${el.clientWidth}`),
  );
  expect(wider).toEqual([]);
}

/** A part of a panel is on the screen, whole. */
async function inSight(part: Locator) {
  await part.scrollIntoViewIfNeeded();
  await expect(part).toBeInViewport({ ratio: 1 });
}

/** A sparkline is on the screen, and joins two samples at least. */
async function lineInSight(panel: Locator) {
  const spark = panel.locator("[data-reading='context'] svg.lm-spark");
  await inSight(spark);
  await expect(spark.locator("path")).toHaveAttribute("d", /L/);
}

// The plugin's own page on a stubbed SDK, its bridge answering the committed fixtures: the built-in
// engine's card and the rows under Servers at 360 px, with reduced motion.
test("the readings hold at 360px in light and dark", async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await serve(page);
  const grounds = new Set<string>();
  for (const scheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.goto("/local-models-fixture/index.html");
    await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
    grounds.add(await page.evaluate(() => getComputedStyle(document.body).backgroundColor));
    await page.getByRole("button", { name: "My models" }).click();

    // The built-in engine's card, its memory followed by the pid the plugin was answered.
    await page.getByRole("button", { name: "Load", exact: true }).click();
    const card = page.locator(".lm-engine .lm-live");
    await expect(card.locator("[data-reading='memory']")).toContainText("6 GB");
    await fits(page);
    await inSight(card.locator("[data-reading='generation'] [data-source]"));
    await lineInSight(card);
    await page.screenshot({ path: info.outputPath(`card-${scheme}.png`) });

    // A value says what gave it when the Tab key reaches it, with a ring, inside the page's width.
    const value = card.locator("[data-reading='memory'] [data-source]");
    await card.locator("[data-reading='queue'] [data-source]").focus();
    await page.keyboard.press("Tab");
    await expect(value).toBeFocused();
    await expect(value).not.toHaveCSS("outline-style", "none");
    const tip = page.getByRole("tooltip");
    await expect(tip).toContainText("/bin/ps, pid 4242");
    const box = await tip.boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
    await page.keyboard.press("Escape");
    await expect(tip).toBeHidden();

    // Every loaded model's row under Servers: a reading, a missing sentence and a sparkline.
    await page.getByRole("tab", { name: "Servers" }).click();
    const rows = page.locator(".lm-live-row .lm-live");
    await expect(rows).toHaveCount(4);
    await fits(page);
    await inSight(rows.getByText(catalog["live.missing.server"]).first());
    await inSight(rows.getByText(catalog["live.missing.process"]).first());
    await page.screenshot({ path: info.outputPath(`servers-${scheme}.png`) });
    const llama = rows.filter({ has: page.locator("[data-source*='llama.cpp']") }).first();
    await inSight(llama.locator("[data-reading='generation'] [data-source]"));
    await lineInSight(llama);
    await fits(page);
  }
  // Each scheme was drawn: its page has a ground of its own.
  expect(grounds.size).toBe(2);
});

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { ggufBytes, modelMeta } from "../../../plugins/local-models/dev/gguf-write.mjs";

const plugin = join(import.meta.dirname, "../../../plugins/local-models");
const fixture = (name: string) => readFileSync(join(plugin, "tests/fixtures/live", name), "utf8");
const catalog = JSON.parse(readFileSync(join(plugin, "messages/en.json"), "utf8"));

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
    "/bin/ps": fixture("ps.txt"),
    "/usr/sbin/lsof": fixture("lsof.txt"),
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
        emit("proc.output", { procId, stream: "stdout", encoding: "utf8", data });
        emit("proc.exit", { procId, code: 0 });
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
    plugin.mount({
      messages: {
        ready: Promise.resolve(),
        t: (id, params = {}) =>
          String(answers.words[id]).replace(/\\{(\\w+)\\}/g, (_, name) => params[name] ?? ""),
        language: () => "en",
        onChange: () => () => {},
      },
      settings: { get: async () => undefined, onChange: () => () => {} },
      commands: { on() {} },
      dnd: {},
      bridge: {
        onEvent: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
        call: async (method, params = {}) => (methods[method] ?? (() => fail("unsupported")))(params),
      },
    });
  }
`;

async function open(page: Page) {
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
  await page.goto("/local-models-fixture/index.html");
  await page.getByRole("button", { name: "My models" }).click();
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

// The plugin's own page on a stubbed SDK, its bridge answering the committed fixtures: the built-in
// engine's card and the rows under Servers at 360 px, with reduced motion.
test("the readings hold at 360px in light and dark", async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const scheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await open(page);

    // The built-in engine's card, its memory followed by the pid the plugin was answered.
    await page.getByRole("button", { name: "Load", exact: true }).click();
    const card = page.locator(".lm-engine .lm-live");
    await expect(card.locator("[data-reading='memory']")).toContainText("6 GB");
    await fits(page);
    await inSight(card.locator("[data-reading='generation'] [data-source]"));
    await inSight(card.locator("svg.lm-spark").first());
    await page.screenshot({ path: info.outputPath(`card-${scheme}.png`) });

    // A value says what gave it when it is focused, inside the page's width.
    await card.locator("[data-reading='memory'] [data-source]").focus();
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
    const absent = rows.getByText(catalog["live.missing.server"]).first();
    await inSight(absent);
    await page.screenshot({ path: info.outputPath(`servers-${scheme}.png`) });
    const llama = rows.filter({ has: page.locator("[data-source*='llama.cpp']") }).first();
    await inSight(llama.locator("[data-reading='generation'] [data-source]"));
    await inSight(llama.locator("svg.lm-spark").first());
    await fits(page);
  }
});

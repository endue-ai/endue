import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { DEFAULT_THEME_SETTINGS, resolveTheme } from "../src/theme";

const app = join(import.meta.dirname, "../../../apps/local-models");
const catalog = JSON.parse(readFileSync(join(app, "messages/en.json"), "utf8"));
const { themes } = JSON.parse(readFileSync(join(app, "../theme/app.json"), "utf8")).contributes;
const model = readFileSync(join(app, "tests/fixtures/inside/mixed.gguf"));

/** A scheme as the desk resolves it for an app's page, with reduced motion. */
const themeOf = (scheme: "dark" | "light") =>
  resolveTheme(
    themes,
    { ...DEFAULT_THEME_SETTINGS, scheme },
    { dark: scheme === "dark", highContrast: false, reducedMotion: true },
  );

/** One model file in the library and no server: what the page's desk answers. */
const answers = {
  file: "mixed.gguf",
  gguf: model.toString("base64"),
  size: model.length,
  words: catalog,
  themes: { dark: themeOf("dark"), light: themeOf("light") },
};

const host = `
  const answers = ${JSON.stringify(answers)};
  const fail = (code) => { throw Object.assign(new Error(code), { code }); };
  const methods = {
    "net.connect": () => fail("io_error"),
    "proc.spawn": () => fail("not_found"),
    "fs.list": ({ path }) => path.endsWith("/.endue/local-models/models")
      ? { entries: [{ name: answers.file, kind: "file", size: answers.size }] }
      : fail("not_found"),
    "fs.read": ({ path, offset = 0, length }) => {
      if (!path.endsWith(answers.file)) fail("not_found");
      const bytes = atob(answers.gguf);
      const end = length === undefined ? bytes.length : offset + length;
      return { content: btoa(bytes.slice(offset, end)), encoding: "base64", size: answers.size };
    },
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
    app.mount({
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
        onEvent: () => () => {},
        call: async (method, params = {}) => (methods[method] ?? (() => fail("unsupported")))(params),
      },
    });
  }
`;

/** Serve the page and its desk; `flat` withholds WebGPU and WebGL2 so the flat diagram is drawn. */
async function serve(page: Page, flat: boolean) {
  await page.addInitScript((withhold) => {
    Object.defineProperty(navigator, "userAgentData", { value: { platform: "macOS" } });
    if (!withhold) return;
    Object.defineProperty(navigator, "gpu", { value: undefined });
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      kind: string,
      ...rest: unknown[]
    ) {
      return kind === "webgpu" || kind === "webgl2"
        ? null
        : get.call(this, kind as "2d", ...(rest as []));
    } as typeof get;
  }, flat);
  await page.route("**/_desk/app-sdk.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: host }),
  );
  await page.route("**/local-models-fixture/**", (route) => {
    const { pathname } = new URL(route.request().url());
    const name = pathname.slice(pathname.indexOf("/local-models-fixture/") + 22);
    return route.fulfill({ path: join(app, "ui", name) });
  });
}

/** Open Inside on the library's file. */
async function openInside(page: Page) {
  await page.goto("/local-models-fixture/index.html");
  await page.getByRole("button", { name: catalog["section.inside"] }).click();
  const inside = page.locator(".lm-inside");
  await expect(inside.locator(".lm-in-parts button").first()).toBeVisible();
  return inside;
}

/** Nothing scrolls sideways: not the document, and not the page inside it. */
async function fits(page: Page) {
  const wider = await page.evaluate(() =>
    [document.documentElement, document.body, ...document.querySelectorAll(".lm-page, .lm-inside")]
      .filter((el) => el.scrollWidth > el.clientWidth)
      .map((el) => `${el.className || el.tagName}: ${el.scrollWidth} > ${el.clientWidth}`),
  );
  expect(wider).toEqual([]);
}

// The app's own page on a stubbed SDK with one model file in its library, drawn flat at 360 px.
test("Inside holds at 360px in light and dark, with the parts list under the view", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await serve(page, true);
  for (const scheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const inside = await openInside(page);
    await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
    await expect(inside).toHaveAttribute("data-mode", "flat");
    await expect(inside.getByText(catalog["inside.mode.flat"])).toBeVisible();
    await fits(page);

    // The parts list sits below the view, the caption is in sight under it.
    const view = await inside.locator(".lm-in-view").boundingBox();
    const list = await inside.locator(".lm-in-parts").boundingBox();
    expect(view && list && list.y >= view.y + view.height - 1).toBe(true);
    const caption = inside.locator(".lm-in-caption");
    await caption.scrollIntoViewIfNeeded();
    await expect(caption).toBeInViewport();
    await expect(caption).toHaveText(catalog["inside.caption"]);
    // Nothing of the view runs under the list: the caption ends before the list begins.
    const under = await caption.boundingBox();
    const top = await inside.locator(".lm-in-parts").boundingBox();
    expect(under && top && under.y + under.height <= top.y + 1).toBe(true);

    // A part's card opens from the list, by keyboard, and stays inside the page's width.
    const part = inside.locator(".lm-in-parts button[data-part='block.2.ffn']");
    await part.scrollIntoViewIfNeeded();
    await part.focus();
    await page.keyboard.press("Enter");
    const card = inside.locator(".lm-in-card");
    await expect(card.locator("h3")).toHaveText("Block 3: feed-forward");
    await expect(card).toContainText(catalog["inside.what.ffn"]);
    await card.scrollIntoViewIfNeeded();
    const box = await card.boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
    const table = await card.locator("table").boundingBox();
    expect((table?.x ?? 0) + (table?.width ?? 0)).toBeLessThanOrEqual(
      (box?.x ?? 0) + (box?.width ?? 0),
    );
    await fits(page);
    await page.screenshot({ path: info.outputPath(`inside-${scheme}.png`), fullPage: true });
    await card.getByRole("button").first().click();
    await expect(card).toBeHidden();
    await expect(part).toBeFocused();
  }
});

// The same page with what this browser draws with: its WebGPU, else its WebGL2. The shaders compile
// and the canvas is drawn, or the page would have fallen back.
test("Inside draws with the browser's GPU", async ({ page }, info) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await serve(page, false);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto("/local-models-fixture/index.html");
  const has = await page.evaluate(async () => ({
    gpu: Boolean(
      await (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter(),
    ),
    gl: Boolean(document.createElement("canvas").getContext("webgl2")),
  }));
  test.skip(!has.gpu && !has.gl, "this browser has neither WebGPU nor WebGL2");
  await page.getByRole("button", { name: catalog["section.inside"] }).click();
  const inside = page.locator(".lm-inside");
  await expect(inside).toHaveAttribute("data-mode", has.gpu ? "gpu" : "gl");
  const canvas = inside.locator("canvas.lm-in-canvas");
  await expect(canvas).toBeVisible();
  // Beside the view the long parts list scrolls in its own column; the page itself does not.
  const scrolls = await page.evaluate(() => {
    const of = (el: Element | null) => (el ? el.scrollHeight > el.clientHeight : undefined);
    return {
      list: of(document.querySelector(".lm-in-parts")),
      page: of(document.querySelector(".lm-inside")),
    };
  });
  expect(scrolls).toEqual({ list: true, page: false });
  // A drawn scene does not compress like a blank canvas does.
  const shot = await canvas.screenshot({ path: info.outputPath("inside-gpu.png") });
  expect(shot.length).toBeGreaterThan(4000);
  expect(errors).toEqual([]);
});

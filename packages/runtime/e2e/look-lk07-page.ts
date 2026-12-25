// The page side of LK-07's look spec (look-lk07.spec.ts) and the errors' (look-errors.spec.ts): the
// SDK a page imports on the SDK's test host, and what every page is checked for.
import { expect, type FrameLocator, type Page } from "@playwright/test";

/** The SDK the page imports, on the SDK's test host: its bridge asks `__lkCall` here. */
export const sdk = (src: string) => `
import * as sdk from "${src}/app-sdk/src/index.ts";
import { createTestHost } from "${src}/app-sdk/src/testing/index.ts";
import { StubError } from "${src}/bridge/src/index.ts";
export * from "${src}/app-sdk/src/index.ts";
export function defineUiApp(app) {
  const lk = window.__lk;
  let next = 0;
  const ask = (method) => async (params) => {
    const answer = await window.__lkCall(method, params);
    if (answer.error) throw new StubError(answer.error, answer.message ?? method + ": " + answer.error);
    if (method !== "proc.spawn") return answer.result;
    const procId = "p" + ++next, run = answer.result;
    setTimeout(() => {
      const emit = (stream, data) => data && host.emit({ event: "proc.output",
        data: { procId, stream, data, encoding: run.encoding ?? "utf8" } });
      emit("stdout", run.out);
      emit("stderr", run.err);
      if (run.code !== null) host.emit({ event: "proc.exit", data: { procId, code: run.code } });
    }, 0);
    return { procId, pid: 4000 + next };
  };
  const host = createTestHost({
    appId: lk.id, instance: lk.id, state: lk.state, settings: {}, language: lk.language ?? "en",
    messages: { folder: "messages", catalogs: { [lk.language ?? "en"]: lk.words } },
    commands: Object.fromEntries(lk.commands.map((id) => [id, (args) => ask("cmd:" + id)(args)])),
    manifestCommands: lk.own ?? [],
    handlers: Object.fromEntries(lk.methods.map((method) => [method, ask(method)])),
  });
  window.__lkHost = host;
  const theme = (state) => {
    const root = document.documentElement;
    for (const [name, value] of Object.entries(state.variables)) root.style.setProperty(name, value);
    Object.assign(root.dataset, { scheme: state.scheme, contrast: state.contrast, motion: "reduce" });
  };
  theme(lk.theme);
  const mounted = sdk.defineUiApp(app, { ...host.transport, theme });
  host.theme(lk.theme);
  return mounted;
}`;

/** The page's header: `.desk-header` with its title, or a tool's bar with its title. */
const TITLE = ".desk-header .desk-header-title, .desk-bar .desk-bar-title";

/** The header shows its title, draws no SVG of its own (only `<desk-icon>`), and the page reads at 14px. */
export async function reads(at: Page | FrameLocator, titled = true) {
  const html = at.locator("html");
  if (titled) {
    const title = at.locator(`${TITLE} >> visible=true`).first();
    await expect.soft(title, "the page opens with its header").toBeVisible();
    const own = await title.evaluate((el) => {
      const row = el.closest(".desk-header, .desk-bar") as Element;
      return row.querySelectorAll("svg:not(desk-icon svg)").length;
    });
    expect.soft(own, "the header draws icons from the set").toBe(0);
  }
  const size = await html.evaluate(() => getComputedStyle(document.body).fontSize);
  if (titled) expect.soft(size, "the page's UI text is 14px").toBe("14px");
}

/** Nothing on the page scrolls sideways at `width`. */
export async function holds(at: Page | FrameLocator, width: number) {
  const html = at.locator("html");
  await expect.poll(() => html.evaluate(() => innerWidth)).toBe(width);
  const wide = await html.evaluate(() => document.documentElement.scrollWidth);
  expect.soft(wide, "the page scrolls sideways").toBeLessThanOrEqual(width);
}

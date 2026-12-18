// An empty file window offers the files its app opened lately (ADR 0809): each file app's own page
// on the SDK's test host, the desk answering desk.files.recent-here, in the desk's two schemes.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { DEFAULT_THEME_SETTINGS, resolveTheme } from "../src/theme";

const repo = join(import.meta.dirname, "../../..");
const WINDOW = { width: 900, height: 640 };
test.use({ viewport: WINDOW, deviceScaleFactor: 1, locale: "en-US", timezoneId: "UTC" });

const files = [
  { path: "~/Documents/Budget 2027.xlsx", name: "Budget 2027.xlsx", folder: "~/Documents" },
  { path: "~/Downloads/team.csv", name: "team.csv", folder: "~/Downloads" },
];

type Scheme = "light" | "dark";
type Host = { __host: { ran: ReadonlyArray<{ name: string; args: unknown }> } };

/** The SDK the page imports, on the test host; `answer` is what desk.files.recent-here says. */
function sdk(app: string, scheme: Scheme, answer: unknown) {
  const json = (path: string) => JSON.parse(readFileSync(join(repo, "apps", app, path), "utf8"));
  const manifest = json("app.json");
  const { themes } = json("../theme/app.json").contributes;
  const system = { dark: scheme === "dark", highContrast: false, reducedMotion: true };
  const theme = resolveTheme(themes, { ...DEFAULT_THEME_SETTINGS, scheme }, system);
  const at = (path: string) => `/@fs${join(repo, path).split("\\").join("/")}`;
  return `import * as real from "${at("packages/app-sdk/src/index.ts")}";
  import { createTestHost } from "${at("packages/app-sdk/src/testing/index.ts")}";
  export * from "${at("packages/app-sdk/src/index.ts")}";
  const theme = ${JSON.stringify({ ...theme, reducedMotion: true })};
  const host = (window.__host = createTestHost({ appId: ${JSON.stringify(manifest.id)},
    grants: ${JSON.stringify(manifest.permissions)},
    messages: { folder: "messages", catalogs: { en: ${JSON.stringify(json("messages/en.json"))} } },
    commands: { "desk.files.recent-here": () => (${JSON.stringify(answer)}), "desk.files.open": () => ({}) } }));
  const root = document.documentElement;
  for (const [name, value] of Object.entries(theme.variables)) root.style.setProperty(name, value);
  Object.assign(root.dataset, { scheme: theme.scheme, contrast: theme.contrast, motion: "reduce" });
  export const defineUiApp = (app) => { const ctx = real.defineUiApp(app, host.transport); host.theme(theme); return ctx; };`;
}

async function empty(page: Page, app: string, scheme: Scheme, answer: unknown) {
  await page.unrouteAll();
  const body = sdk(app, scheme, answer);
  await page.route("**/_desk/app-sdk.js", (r) =>
    r.fulfill({ contentType: "text/javascript", body }),
  );
  await page.route(`**/${app}-start/**`, (route) => {
    const file = new URL(route.request().url()).pathname.split(`/${app}-start/`)[1] ?? "";
    return route.fulfill({ path: join(repo, "apps", app, file) });
  });
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
  await page.goto(`/${app}-start/ui/index.html`);
  await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
  await expect(page.locator("#empty")).toBeVisible();
}

const APPS = ["sheets", "docs", "slides", "reader", "images", "player", "archives", "data"];

test("every file app's empty window offers its recent files and opens one on a press", async ({
  page,
}, info) => {
  for (const app of APPS) {
    await empty(page, app, "light", { files });
    const rows = page.locator("#empty .desk-start-file");
    await expect(rows, app).toHaveCount(2);
    await expect(page.locator("#empty .desk-start-hint"), app).toHaveCount(2);
    await rows.nth(1).click();
    const ran = () => page.evaluate(() => (window as never as Host).__host.ran.at(-1));
    await expect
      .poll(ran, app)
      .toEqual({ name: "desk.files.open", args: { path: files[1]?.path } });
    if (app === "sheets" || app === "reader")
      await page.screenshot({ path: info.outputPath(`${app}-light.png`), animations: "disabled" });
  }
});

test("with nothing opened yet, the window says only how else to begin", async ({ page }, info) => {
  for (const scheme of ["light", "dark"] as const) {
    await empty(page, "docs", scheme, { files: [] });
    await expect(page.locator("#empty .desk-start-hint")).toHaveCount(2);
    await expect(page.locator("#empty .desk-start-file")).toHaveCount(0);
    await page.screenshot({
      path: info.outputPath(`docs-none-${scheme}.png`),
      animations: "disabled",
    });
  }
  await empty(page, "sheets", "dark", { files });
  await page.screenshot({ path: info.outputPath("sheets-dark.png"), animations: "disabled" });
});

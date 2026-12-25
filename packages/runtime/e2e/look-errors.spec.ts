// What a person sees when something fails (ADR 0932): apps on their own pages, on the SDK's test host
// with a machine that refuses, in light and dark at 962x680 and at 360 px wide. Each says what
// happened in its title, in the text's colour, and keeps the system's own words behind closed Details.
import * as fs from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { DEFAULT_THEME_SETTINGS, resolveTheme } from "../src/theme";
import { LOOKS, type Look } from "./look-errors-looks";
import { readable } from "./look-errors-panel";
import { holds, sdk } from "./look-lk07-page";

const repo = join(import.meta.dirname, "../../..");
const read = (path: string) => fs.readFileSync(join(repo, path), "utf8");
const { themes } = JSON.parse(read("apps/theme/app.json")).contributes;
const words = (app: string, language: string) => {
  const catalog = `apps/${app}/messages/${language}.json`;
  return fs.existsSync(join(repo, catalog)) ? JSON.parse(read(catalog)) : {};
};
type Scheme = "dark" | "light";
const SCHEMES = ["light", "dark"] as const;
const themeOf = (scheme: Scheme) =>
  resolveTheme(
    themes,
    { ...DEFAULT_THEME_SETTINGS, scheme },
    { dark: scheme === "dark", highContrast: false, reducedMotion: true },
  );
const WIDE = { width: 962, height: 680 };
test.use({ viewport: WIDE, deviceScaleFactor: 1, timezoneId: "UTC", locale: "en-US" });

const HOST =
  "proc.spawn proc.write proc.kill proc.resize proc.signal store.get store.set store.delete ui.notify";

async function open(page: Page, look: Look, scheme: Scheme) {
  const store = new Map<string, unknown>();
  await page.exposeFunction("__lkCall", async (method: string, params: Record<string, unknown>) => {
    try {
      const key = `${params?.key}`;
      if (method === "store.get")
        return { result: store.has(key) ? { value: store.get(key) } : {} };
      if (method === "store.set") return { result: store.set(key, params.value) && {} };
      if (method === "ui.notify") return { result: {} };
      const result = await look.call(method, params);
      return result === undefined ? { error: "unsupported" } : { result };
    } catch (error) {
      const { code, message } = error as { code?: string; message: string };
      return { error: code ?? "internal", message };
    }
  });
  const language = look.language ?? "en";
  const manifest = JSON.parse(read(`apps/${look.folder}/app.json`));
  const lk = {
    id: manifest.id,
    own: manifest.contributes?.commands,
    language,
    state: look.state,
    commands: look.commands ?? [],
    methods: [...HOST.split(" "), ...(look.methods ?? [])],
    // Database reads its words itself (ui/strings).
    words: words(look.folder, language),
    theme: themeOf(scheme),
  };
  await page.addInitScript((lk) => Object.assign(window, { __lk: lk }), lk);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "platform", { value: "MacIntel" });
    Object.defineProperty(navigator, "userAgentData", { value: { platform: "macOS" } });
  });
  await page.clock.setFixedTime(new Date("2026-12-23T09:00:00Z"));
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
  await page.route("**/_desk/app-sdk.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: sdk(`/@fs${repo}/packages`) }),
  );
  const at = `/look-errors/${look.folder}/`;
  for (const [from, folder] of [
    [at, `apps/${look.folder}/ui`],
    ["/endue.owners/lib/", "apps/owners/lib"],
  ] as const)
    await page.route(`**${from}**`, (route) => {
      const { pathname } = new URL(route.request().url());
      return route.fulfill({ path: join(repo, folder, pathname.slice(from.length)) });
    });
  await page.goto(`${at}index.html`);
  await look.go?.(page);
}

for (const look of LOOKS)
  for (const scheme of SCHEMES) {
    const name = [look.folder, look.what].filter(Boolean).join("-");
    test(`${name} says a failure a person can read in ${scheme}`, async ({ page }, info) => {
      await open(page, look, scheme);
      const panel = await readable(page, look.raw);
      await page.screenshot({ path: info.outputPath(`${name}-${scheme}.png`) });
      await page.setViewportSize({ width: 360, height: WIDE.height });
      await holds(page, 360);
      await page.screenshot({ path: info.outputPath(`${name}-${scheme}-narrow.png`) });
      const box = await panel.boundingBox();
      expect.soft(box?.width, "the panel fits a narrow window").toBeLessThanOrEqual(360);
    });
  }

import { readFileSync } from "node:fs";
import { extname, join } from "node:path";
import type { ThemePackage } from "@endue-ai/bridge";
import { expect, type Frame, type Locator, type Page, test } from "@playwright/test";
import { openShell } from "./shell-helpers";

// LK-10 (#1474): the built-in and market themes carry the attention status and paper, the theme
// studio's editor edits paper, and the daily page opens with the briefing title. Each theme is
// previewed on the whole desk (themes.previewDraft, as the studio's editor previews a draft) over a
// page of the kit's roles in the Notes window; the editor is the studio's own; the daily page is
// desk.today drawn by desk.universal. Pictures of the window alone, at 962x680, in both schemes.
const repo = join(import.meta.dirname, "../../..");
const SIZE = { width: 962, height: 680 };
const SCHEMES = ["light", "dark"] as const;
type Scheme = (typeof SCHEMES)[number];

test.use({ viewport: SIZE, deviceScaleFactor: 1, timezoneId: "Asia/Seoul", locale: "en-US" });

const read = (path: string) => readFileSync(join(repo, path), "utf8");
const builtIn = (name: string) =>
  (JSON.parse(read(`apps/${name}/app.json`)) as { theme: ThemePackage }).theme;
const market = (name: string) =>
  (JSON.parse(read(`market/themes/${name}.desk-theme`)) as { manifest: { theme: ThemePackage } })
    .manifest.theme;
const THEMES: ReadonlyArray<readonly [string, string, () => ThemePackage]> = [
  ...["theme-amber", "theme-fjord", "theme-glass", "theme-paper"].map(
    (name) => [name, `apps/${name}`, () => builtIn(name)] as const,
  ),
  ...["graphite", "lagoon"].map(
    (name) => [`market-${name}`, "market/themes", () => market(name)] as const,
  ),
];
/** The themes with a paper of their own; the others keep Ink's. */
const OWN_PAPER = new Set(["theme-amber", "theme-paper"]);
const INK = { background: "rgb(255, 255, 255)", text: "rgb(24, 23, 26)" };

const MEDIA: Record<string, string> = {
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
};

/** A built-in theme's fonts and images, served at /lk10-assets/<theme>/<path> for its preview. */
async function serveAssets(page: Page, name: string, folder: string, theme: ThemePackage) {
  const paths = [
    ...(theme.type?.fonts ?? []).map((f) => f.src),
    ...SCHEMES.flatMap((s) => theme[s]?.backdrop?.image ?? []),
  ];
  await page.route(`**/lk10-assets/${name}/**`, (route) => {
    const path = new URL(route.request().url()).pathname.replace(`/lk10-assets/${name}/`, "");
    if (!paths.includes(path)) return route.fulfill({ status: 404 });
    return route.fulfill({
      body: readFileSync(join(repo, folder, path)),
      contentType: MEDIA[extname(path)] ?? "application/octet-stream",
      headers: { "access-control-allow-origin": "*" },
    });
  });
  const origin = new URL(page.url()).origin;
  return Object.fromEntries(paths.map((p) => [p, `${origin}/lk10-assets/${name}/${p}`]));
}

/** A page of the kit's roles: the briefing title, each status with attention, and a page on paper. */
const SAMPLE = `
  <header class="desk-header"><div class="desk-header-text">
    <h1 class="desk-header-title">Roles</h1>
    <p class="desk-header-desc">What this theme answers for the kit's roles.</p>
  </div></header>
  <p class="desk-brief">Two things wait on you this morning.</p>
  <ul class="lk10-status">
    ${["success", "warning", "danger", "info", "status-attention"]
      .map(
        (s) => `<li style="background: var(--desk-${s}-soft); color: var(--desk-text)">
          <span class="desk-dot" style="background: var(--desk-${s})"></span>
          <span style="color: var(--desk-${s}-text)">${s === "status-attention" ? "Needs you" : s}</span>
          <span>A sentence on its soft surface.</span></li>`,
      )
      .join("")}
  </ul>
  <article class="desk-paper lk10-page" id="lk10-paper">
    <h2>A page of a document</h2>
    <p>Body text sits on the theme's paper, Ink's unless the theme gives its own.</p>
    <p class="desk-muted">A muted line on the same page.</p>
  </article>`;
const SAMPLE_CSS = `
  #lk10-sample { position: fixed; inset: 0; z-index: 10; overflow: auto; padding: var(--desk-space-6);
    background: var(--desk-background); color: var(--desk-text); display: grid; gap: var(--desk-space-4);
    align-content: start; }
  .lk10-status { display: grid; gap: var(--desk-space-2); margin: 0; padding: 0; list-style: none; }
  .lk10-status li { display: flex; align-items: center; gap: var(--desk-space-2);
    padding: var(--desk-space-2) var(--desk-space-3); border-radius: var(--desk-radius-md); }
  .lk10-page { padding: var(--desk-space-6); max-width: 560px; }
  .lk10-page h2 { margin: 0 0 var(--desk-space-2); font-size: var(--desk-text-lg); }
  .lk10-page p { margin: 0 0 var(--desk-space-2); }`;

async function notesFrame(page: Page): Promise<{ frame: Frame; pane: Locator }> {
  await page.goto("/design-system.html");
  await page.waitForFunction(() => window.__desk !== undefined);
  await page.evaluate(() => window.__desk.runtime.apps?.ready);
  // The Notes window fills the page, so the picture is the window at 962x680.
  await page.addStyleTag({
    content: `[data-surface="endue.notes"], [data-surface="endue.notes"] iframe {
      position: fixed !important; inset: 0 !important; width: 100vw !important;
      height: 100vh !important; z-index: 1000; }`,
  });
  const pane = page.locator('[data-surface="endue.notes"] iframe');
  await expect(pane).toBeVisible();
  const frame = await (await pane.elementHandle())?.contentFrame();
  if (!frame) throw new Error("no Notes frame");
  await frame.waitForLoadState();
  await frame.locator("body").evaluate(
    (body, [html, css]) => {
      const doc = body.ownerDocument;
      const style = doc.createElement("style");
      style.textContent = css;
      const sample = doc.createElement("main");
      sample.id = "lk10-sample";
      sample.innerHTML = html;
      doc.head.append(style);
      body.append(sample);
    },
    [SAMPLE, SAMPLE_CSS] as const,
  );
  return { frame, pane };
}

test.describe("LK-10 themes", () => {
  for (const [name, folder, theme] of THEMES) {
    test(`${name} answers attention and paper in both schemes`, async ({ page }, info) => {
      const { frame, pane } = await notesFrame(page);
      const block = theme();
      const files = folder.startsWith("apps/") ? await serveAssets(page, name, folder, block) : {};
      const papers: Array<{ background: string; text: string }> = [];
      for (const scheme of SCHEMES) {
        await page.evaluate(
          ([t, f, s]) => window.__desk.runtime.themes.previewDraft(t, f, s as Scheme),
          [block, files, scheme] as const,
        );
        await expect(frame.locator("html")).toHaveAttribute("data-scheme", scheme);
        await frame.evaluate(() => document.fonts.ready.then(() => undefined));
        await pane.screenshot({ path: info.outputPath(`${name}-roles-${scheme}.png`) });
        papers.push(
          await frame.locator("#lk10-paper").evaluate((el) => ({
            background: getComputedStyle(el).backgroundColor,
            text: getComputedStyle(el).color,
          })),
        );
      }
      // The paper: the theme's own where it sets one, Ink's otherwise, and the same in both schemes.
      for (const paper of papers)
        if (OWN_PAPER.has(name)) expect(paper, name).not.toEqual(INK);
        else expect(paper, name).toEqual(INK);
      expect(papers[0]).toEqual(papers[1]);
    });
  }
});

test.describe("LK-10 theme studio", () => {
  test("the editor shows paper with its text and lets a person change it", async ({
    page,
  }, info) => {
    await openShell(page, "?themes=1&lang=en");
    const studio = page.getByRole("dialog", { name: "Themes" });
    await page.evaluate(() =>
      window.__shell.desk.runtime.commands.run("desk.theme.edit", { id: "test.theme" }),
    );
    await expect(studio).toBeVisible();
    for (const scheme of SCHEMES) {
      await page.evaluate(
        (s) => window.__shell.desk.runtime.commands.run(`desk.theme.${s}`),
        scheme,
      );
      await studio.locator(`[data-key="scheme-${scheme}"]`).click();
      const body = studio.locator(".theme-editor-body");
      await body.evaluate((el) => el.scrollIntoView({ block: "start" }));
      await studio.screenshot({ path: info.outputPath(`studio-editor-${scheme}.png`) });
      // The paper section, opened and in view (before LK-10 there was none: the sections' end).
      const paper = studio.locator('[data-section="paper"]');
      if ((await paper.count()) > 0) {
        if ((await paper.getAttribute("open")) === null) await paper.locator("> summary").click();
        await paper.evaluate((el) => el.scrollIntoView({ block: "start" }));
      } else {
        const last = studio.locator(".theme-section").last();
        await last.evaluate((el) => el.scrollIntoView({ block: "end" }));
      }
      await studio.screenshot({ path: info.outputPath(`studio-editor-sections-${scheme}.png`) });
    }
    // The paper section: a page in the paper's colours with its text, and a control per value.
    const paper = studio.locator('[data-section="paper"]');
    await expect(paper.locator(".theme-paper-sample")).toBeVisible();
    const sample = paper.locator(".theme-paper-sample");
    await expect(sample).toHaveCSS("background-color", INK.background);
    await expect(sample.locator(".theme-paper-sample-title")).toHaveCSS("color", INK.text);
    const surface = paper.locator('[data-key="paper-surface-text"]');
    await surface.fill("#fbf6ea");
    await surface.press("Tab");
    await expect(sample).toHaveCSS("background-color", "rgb(251, 246, 234)");
    const rootVar = (name: string) =>
      page.evaluate(
        (property) => getComputedStyle(document.documentElement).getPropertyValue(property).trim(),
        name,
      );
    await expect.poll(() => rootVar("--desk-paper")).toBe("#fbf6ea");
    // Back to Ink's: the layer goes from the draft.
    await paper.locator('[data-key="paper-ink"]').click();
    await expect.poll(() => rootVar("--desk-paper")).toBe("#ffffff");

    // At 360 px wide the section still holds its controls.
    await page.setViewportSize({ width: 360, height: SIZE.height });
    const overflow = await paper.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});

const UNIVERSAL = '[data-surface="desk.universal"]';

async function openToday(page: Page): Promise<{ frame: Frame; pane: Locator }> {
  await page.clock.setFixedTime("2026-10-30T09:00:00+09:00");
  await page.goto("/views.html?lang=en");
  await page.waitForFunction(() => window.__views !== undefined);
  await page.evaluate(() => window.__views.ready);
  await page.evaluate(() => window.__desk.runtime.apps?.ready);
  await expect
    .poll(() => page.evaluate(() => window.__desk.runtime.commands.has("desk.today.open")))
    .toBe(true);
  await page.evaluate(() => window.__desk.runtime.commands.run("desk.today.open"));
  const pane = page.locator(`${UNIVERSAL} iframe`);
  await expect(page.locator(UNIVERSAL)).toBeVisible();
  const frame = await (await pane.elementHandle())?.contentFrame();
  if (!frame) throw new Error("no universal frame");
  await expect(frame.locator(".desk-universal-page-title")).toBeVisible();
  return { frame, pane };
}

test.describe("LK-10 daily page", () => {
  test("the daily page's first line is the briefing title", async ({ page }, info) => {
    const { frame, pane } = await openToday(page);
    for (const scheme of SCHEMES) {
      await page.evaluate((s) => window.__desk.runtime.commands.run(`desk.theme.${s}`), scheme);
      await expect(frame.locator("html")).toHaveAttribute("data-scheme", scheme);
      for (const view of await frame.locator(".desk-universal-page > desk-universal-view").all())
        await expect(view).toHaveAttribute("state", "ready");
      await pane.screenshot({ path: info.outputPath(`today-page-${scheme}.png`) });
    }
    const first = frame.locator(".desk-universal-page > :first-child");
    await expect(first).toHaveClass(/\bdesk-brief\b/);
    await expect(first).toHaveCSS("font-size", "32px");
    await expect(first).toHaveCSS("font-weight", "700");

    await page.setViewportSize({ width: 360, height: SIZE.height });
    const overflow = await frame.locator("html").evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});

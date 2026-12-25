import { expect, type Page, test } from "@playwright/test";
import { compileDesignSystem } from "../../ui/src/design/compile";

// What the kit shows with a shadow, a surface or a theme colour is gone in forced colours, so
// forced-colors.css draws it again. Each check changes one control where it stands and compares two
// pictures of it. The controls hold no words, so a word's weight cannot pass for a mark, but they are
// as high as a line of words, so an edge that makes a control higher is caught.
const space = '<i style="display:inline-block;width:40px"></i>';
const icon = '<svg width="16" height="16"><path d="M2 8h12" stroke="currentColor" /></svg>';
const pair = (tag: string, name: string, inner: string) =>
  `<${tag} class="${name}" id="one">${inner}</${tag}><${tag} class="${name}" id="two">${inner}</${tag}>`;
const chips = `<div class="desk-chips">${pair("button", "desk-chip", space)}</div>`;
const tabs = `<div class="desk-tabs">${pair("button", "desk-tab", space)}</div>`;
const icons = pair("button", "desk-icon-btn", icon);
const rows = pair("div", "desk-row", "<br />");
const keys = pair("kbd", "desk-kbd", "");
// The answer parts (ADR 0895): what is the best, the step the person is on, what is chosen.
const options = `<div class="desk-options">${pair("section", "desk-option desk-well", space)}</div>`;
const steps = `<ol class="desk-steps-list">${pair("li", "desk-step", '<span class="desk-step-node"></span>')}</ol>`;
const replies = `<div class="desk-replies">${pair("button", "desk-chip", space)}</div>`;
const answerTabs = `<div class="desk-answer-tabs"><div role="tablist">${pair("button", "desk-tab", space).replaceAll("<button", '<button role="tab"')}</div></div>`;
// A page a person works in (ADR 0943): the place they are at, a table's chosen row.
const nav = `<nav class="desk-nav">${pair("a", "desk-nav-item", space)}</nav>`;
const table = `<table class="desk-table"><tbody>${pair("tr", "", `<td>${space}</td>`)}</tbody></table>`;
// A button that is on, a day of a month, and where a drag would land (ADR 0955).
const buttons = pair("button", "desk-btn", space);
const days = pair("button", "desk-month-day", space);
const drops = pair("div", "desk-drop", space);
// A tree's chosen row, the row of a finder that Enter takes, the page that shows and the stage a work
// is at (ADR 0957).
const branches = `<div class="desk-tree">${pair("div", "desk-tree-row", space)}</div>`;
const finds = `<div class="desk-finder-list">${pair("div", "desk-finder-row", space)}</div>`;
const pages = `<nav class="desk-pages">${pair("button", "desk-page", space)}</nav>`;
const stages = `<ol class="desk-stages">${pair("li", "desk-stage", '<span class="desk-stage-mark"></span>')}</ol>`;
const toggles = '<input type="checkbox" role="switch" class="desk-check" id="one" />';
const meter =
  '<div class="desk-meter-track" id="one"><div class="desk-meter-fill" style="width: 40%"></div></div>';

type State = [attribute: string, value: string];
const PRESSED: State = ["aria-pressed", "true"];
const SELECTED: State = ["aria-selected", "true"];
const EXPANDED: State = ["aria-expanded", "true"];
const HOVERED: State = ["data-desk-drop", "copy"];
const chosen = (name: string): State => ["class", `${name} is-selected`];

/** What a person has to be able to see, and what turns it on. */
const STATES: Array<[name: string, html: string, state: State]> = [
  ["a pressed chip", chips, PRESSED],
  ["a selected chip", chips, SELECTED],
  ["a chip with .is-selected", chips, chosen("desk-chip")],
  ["a pressed tab", tabs, PRESSED],
  ["a selected tab", tabs, SELECTED],
  ["a tab with .is-selected", tabs, chosen("desk-tab")],
  ["a pressed icon button", icons, PRESSED],
  ["an icon button whose menu is open", icons, EXPANDED],
  ["a row with data-active", rows, ["data-active", ""]],
  ["a row with .is-active", rows, ["class", "desk-row is-active"]],
  ["the key to press now", keys, ["class", "desk-kbd is-hot"]],
  ["the best option", options, ["data-best", ""]],
  ["the step the person is on", steps, ["aria-current", "step"]],
  ["a pressed reply", replies, PRESSED],
  ["a selected tab of an answer", answerTabs, SELECTED],
  ["the place the person is at", nav, ["aria-current", "page"]],
  ["a table's chosen row", table, SELECTED],
  ["a pressed button", buttons, PRESSED],
  ["the day picked", days, PRESSED],
  ["a place for files with files over it", drops, HOVERED],
  ["a row that a drag would land on", rows, HOVERED],
  ["a switch that is on", toggles, ["checked", ""]],
  ["a tree's chosen row", branches, SELECTED],
  ["the row that Enter takes", finds, SELECTED],
  ["the page that shows", pages, ["aria-current", "page"]],
  ["the stage a work is at", stages, ["aria-current", "step"]],
];

/** Marks that are only a background: hidden and shown must be two different pictures. */
const MARKS: Array<[name: string, html: string]> = [
  ["a chip's edge", chips],
  ["a dot", '<span class="desk-dot" id="one"></span>'],
  ["a dot with a tone", '<span class="desk-dot" data-tone="danger" id="one"></span>'],
  ["the star", '<span class="desk-star" id="one"></span>'],
  ["a skeleton", '<span class="desk-skeleton" id="one"></span>'],
  ["a reply's edge", replies],
  ["a meter", meter],
  ["a switch that is off", toggles],
  ["a count", '<span class="desk-count" id="one">&nbsp;</span>'],
  // An app's tile and what stands at its corner (ADR 0944).
  ["an app's mark", '<span class="desk-app-mark" data-hue="amber" id="one"></span>'],
  ["an avatar", '<span class="desk-avatar" id="one"></span>'],
  ["an agent's avatar", '<span class="desk-avatar is-agent" id="one"></span>'],
  [
    "a mark's badge",
    '<span class="desk-app-mark"><span class="desk-app-badge" id="one">&nbsp;</span></span>',
  ],
  [
    "a span of a day",
    '<div class="desk-day-track"><div class="desk-span" id="one" style="width: 50%"></div></div>',
  ],
];

/** The kit's sheets on an otherwise empty page, in forced colours, with the mouse out of the way. */
async function open(page: Page, scheme: "dark" | "light") {
  await page.emulateMedia({
    colorScheme: scheme,
    forcedColors: "active",
    reducedMotion: "reduce",
  });
  await page.route("**/forced-colors-fixture.html", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en" style="color-scheme: ${scheme}"><title>Kit</title>
        <link rel="stylesheet" href="/_desk/tokens.css" />
        <link rel="stylesheet" href="/_desk/base.css" />
        <div id="stage" style="width: 240px; height: 96px; padding: 16px"></div>`,
    }),
  );
  await page.goto("/forced-colors-fixture.html");
  expect(await page.evaluate(() => matchMedia("(forced-colors: active)").matches)).toBe(true);
}

/** Shows a part once it has come in: a skeleton waits, then fades in, and a picture may be earlier. */
const show = (page: Page, html: string) =>
  page.locator("#stage").evaluate(async (stage, inner) => {
    stage.innerHTML = inner;
    const ends = (one: Animation) => Number.isFinite(one.effect?.getComputedTiming().endTime);
    const coming = stage.getAnimations({ subtree: true }).filter(ends);
    await Promise.all(coming.map((one) => one.finished));
  }, html);
const turnOn = (page: Page, [attribute, value]: State) =>
  page
    .locator("#one")
    .evaluate((el, [name, set]) => el.setAttribute(name, set), [attribute, value] as const);
const picture = (page: Page) => page.locator("#stage").screenshot({ animations: "disabled" });
const places = (page: Page) =>
  page.locator("#one, #two").evaluateAll((all) =>
    all.map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height };
    }),
  );

/**
 * How many pixels of two pictures are clearly another colour. Not whether their bytes differ: the
 * focus ring's edge is smoothed over what is behind it, so the bytes differ where nothing shows.
 */
async function changed(page: Page, before: Buffer, after: Buffer): Promise<number> {
  const images = [before, after].map((image) => image.toString("base64"));
  return page.evaluate(async (sources) => {
    const [a, b] = await Promise.all(
      sources.map(async (source) => {
        const bytes = Uint8Array.from(atob(source), (char) => char.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
        const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
        if (!context) throw new Error("no canvas");
        context.drawImage(bitmap, 0, 0);
        return context.getImageData(0, 0, bitmap.width, bitmap.height);
      }),
    );
    if (!a || !b || a.width !== b.width || a.height !== b.height) throw new Error("not comparable");
    let count = 0;
    for (let at = 0; at < a.data.length; at += 4)
      if ([0, 1, 2].some((c) => Math.abs((a.data[at + c] ?? 0) - (b.data[at + c] ?? 0)) > 96))
        count += 1;
    return count;
  }, images);
}

/** The least that counts as seen. A dot, the smallest mark, is about 50 pixels. */
const SEEN = 24;

for (const scheme of ["dark", "light"] as const) {
  test(`the kit shows its states in forced colours, and nothing moves, in ${scheme}`, async ({
    page,
  }) => {
    await open(page, scheme);
    for (const [name, html, state] of STATES) {
      await show(page, html);
      const before = await picture(page);
      const placed = await places(page);
      expect(await changed(page, before, await picture(page)), `${name}, twice`).toBe(0);
      await turnOn(page, state);
      expect.soft(await changed(page, before, await picture(page)), name).toBeGreaterThan(SEEN);
      expect.soft(await places(page), `${name}: where it is`).toEqual(placed);
    }
    // Last: the mouse stays where it is put.
    await show(page, rows);
    const away = await picture(page);
    await page.locator("#one").hover();
    const under = await changed(page, away, await picture(page));
    expect.soft(under, "a row under the mouse").toBeGreaterThan(SEEN);
  });

  test(`the kit's marks are there in forced colours in ${scheme}`, async ({ page }) => {
    await open(page, scheme);
    for (const [name, html] of MARKS) {
      await show(page, html);
      const shown = await picture(page);
      await turnOn(page, ["style", "visibility: hidden"]);
      expect.soft(await changed(page, shown, await picture(page)), name).toBeGreaterThan(SEEN);
    }
    await show(page, '<progress class="desk-progress" max="100" value="20" id="one"></progress>');
    const little = await picture(page);
    await turnOn(page, ["value", "80"]);
    const most = await picture(page);
    expect.soft(await changed(page, little, most), "a progress bar").toBeGreaterThan(SEEN);
  });

  test(`forced colours tell focus and choice apart, alone and together, in ${scheme}`, async ({
    page,
  }) => {
    await open(page, scheme);
    for (const [name, html] of [
      ["a chip", chips],
      ["a tab", tabs],
      ["an icon button", icons],
    ] as const) {
      const look = async (focus: boolean, on: boolean) => {
        await show(page, html);
        if (on) await turnOn(page, PRESSED);
        if (focus) {
          await page.keyboard.press("Tab");
          await expect(page.locator("#one")).toBeFocused();
        }
        return picture(page);
      };
      const looks = {
        plain: await look(false, false),
        chosen: await look(false, true),
        focused: await look(true, false),
        both: await look(true, true),
      };
      const all = Object.entries(looks);
      for (const [at, [one, first]] of all.entries())
        for (const [other, second] of all.slice(at + 1))
          expect
            .soft(await changed(page, first, second), `${name}: ${one} and ${other}`)
            .toBeGreaterThan(SEEN);
    }
  });
}

for (const style of ["underline", "boxed", "pill", "segment"])
  test(`forced colours show the chosen tab in the ${style} style, and nothing moves`, async ({
    page,
  }) => {
    await open(page, "dark");
    const tokens = compileDesignSystem({ tabs: { style } });
    await page.evaluate((all) => {
      for (const [key, value] of Object.entries(all)) {
        const name = `--desk-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
        if (name.startsWith("--desk-tab")) document.documentElement.style.setProperty(name, value);
      }
    }, tokens);
    await show(page, tabs);
    const before = await picture(page);
    const placed = await places(page);
    await turnOn(page, SELECTED);
    expect(await changed(page, before, await picture(page))).toBeGreaterThan(SEEN);
    expect(await places(page)).toEqual(placed);
  });

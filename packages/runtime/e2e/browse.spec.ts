import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

// Ways, trees, pages, finders, faces, histories and stages (ADR 0957) as only a browser shows them: how
// they hold in a narrow page, the focus that stays in a tree while its rows are drawn again, and the
// finder that opens over the page with its field ready.
const guide = readFileSync(new URL("../../../docs/design/browse.md", import.meta.url), "utf8");
const MARKUP = [...guide.matchAll(/^```html\n([\s\S]*?)^```/gm)].map((m) => m[1]).join("\n");

/** A page of the kit's sheets with `body`, after `script` has run with the kit's functions. */
async function open(page: Page, body: string, script = ""): Promise<void> {
  await page.route("**/browse-kit.html", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en"><meta charset="utf-8" /><title>Browse</title>
        <link rel="stylesheet" href="/_desk/tokens.css" />
        <link rel="stylesheet" href="/_desk/base.css" />
        <body style="margin: 0; padding: 16px">${body}
        <script type="module">
          import { treeKeys } from "/_desk/ui.js";
          const $ = (selector) => document.querySelector(selector);
          ${script}
          document.body.dataset.ready = "";
        </script></body></html>`,
    }),
  );
  await page.goto("/browse-kit.html");
  await expect(page.locator("body[data-ready]")).toBeAttached();
}
const boxes = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((all) =>
    all.map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height };
    }),
  );
const style = (page: Page, selector: string, property: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el, name) => getComputedStyle(el).getPropertyValue(name), property);

test("the guide's parts hold in a wide and in a narrow page", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 });
  await open(page, MARKUP);
  // Stages in a row, each under its mark; a history's times under one another at the end.
  const [first, second, third] = await boxes(page, ".desk-stage");
  expect([second?.y, third?.y]).toEqual([first?.y, first?.y]);
  const [time, day] = await boxes(page, ".desk-timeline-time");
  expect((time?.x ?? 0) + (time?.width ?? 0)).toBeCloseTo((day?.x ?? 0) + (day?.width ?? 0), 0);
  // The names of a tree's level stand in one line, whether a row opens or not.
  const [folder, file] = await boxes(page, ".desk-tree:not(.is-dense) .desk-tree-name");
  expect((file?.x ?? 0) - (folder?.x ?? 0)).toBe(16);

  await page.setViewportSize({ width: 320, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const [a, b] = await boxes(page, ".desk-stage");
  expect(b?.x).toBe(a?.x);
  expect(b?.y).toBeGreaterThan((a?.y ?? 0) + (a?.height ?? 0));
  // Every page is there, on two lines.
  for (const name of ["1", "2", "3", "24"])
    await expect(page.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
});

test("a long way takes another line, and a long name is cut", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 600 });
  const names = ["Home", "작업", "a".repeat(80), "Projects", "2026", "보고서", "Drafts", "Desk"];
  const steps = names.map((name) => `<li><button class="desk-crumb">${name}</button></li>`);
  await open(page, `<ol class="desk-crumbs">${steps.join("")}</ol>`);
  for (const box of await boxes(page, ".desk-crumb")) {
    expect(box.x).toBeGreaterThanOrEqual(16);
    expect(box.x + box.width).toBeLessThanOrEqual(344);
  }
  expect(new Set((await boxes(page, ".desk-crumb")).map((box) => box.y)).size).toBeGreaterThan(1);
});

// The code box of a page a person works in (ADR 0943, docs/design/pages.md).
test("code scrolls under a name that stays, and what is read wraps", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const line = `desk build --release ${"--feature=한국어-기능 ".repeat(20)}`;
  const head = (name: string) =>
    `<figcaption class="desk-code-head">${name}<button class="desk-btn desk-btn-quiet is-xs">Copy</button></figcaption>`;
  const file = `<code class="desk-code-name">src/${"긴-폴더/".repeat(16)}app.json</code>`;
  await open(
    page,
    `<figure class="desk-code" id="file">${head(file)}<pre tabindex="0">${line}</pre></figure>
     <figure class="desk-code is-wrap" id="command">${head('<span class="desk-code-name">Command line</span>')}<pre>${line}</pre></figure>
     <pre class="desk-code is-wrap" id="log">${line}</pre>`,
  );
  const over = (selector: string) =>
    page.locator(selector).evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect(await over("#file > pre")).toBeGreaterThan(320);
  for (const still of ["#file", "#command", "#command > pre", "#log"])
    expect(await over(still), still).toBe(0);
  for (const copy of await page.getByRole("button", { name: "Copy" }).all())
    await expect(copy).toBeInViewport({ ratio: 1 });
  // A name in words has the page's face, a file's name the code's.
  const face = (selector: string) => style(page, selector, "font-family");
  expect(await face("#file .desk-code-name")).toBe(await face("#log"));
  expect(await face("#command .desk-code-name")).toBe(await face("body"));
});

const TREE = `
  let open = new Set(["packages"]);
  let chosen = "";
  const ALL = [["packages", 1, true], ["runtime", 2], ["ui", 2], ["specs", 1, true], ["desk", 2], ["README.md", 1]];
  const draw = () => {
    let shown = true;
    $("#tree").replaceChildren(...ALL.flatMap(([name, level, opens]) => {
      if (level === 1) shown = open.has(name);
      else if (!shown) return [];
      const row = Object.assign(document.createElement("div"), { className: "desk-tree-row" });
      row.setAttribute("role", "treeitem");
      row.setAttribute("aria-level", level);
      row.setAttribute("aria-selected", String(name === chosen));
      row.style.setProperty("--desk-depth", level - 1);
      if (opens) row.setAttribute("aria-expanded", String(open.has(name)));
      row.innerHTML = '<span class="desk-tree-twisty"></span><span class="desk-tree-name"></span>';
      row.lastElementChild.textContent = name;
      row.addEventListener("click", () => {
        chosen = name;
        if (opens) open.has(name) ? open.delete(name) : open.add(name);
        draw();
      });
      return [row];
    }));
  };
  draw();
  treeKeys($("#tree"));
  window.redraw = draw;`;

test("a tree keeps the focus while its rows are drawn again, and gives one stop to Tab", async ({
  page,
}) => {
  await open(
    page,
    `<button id="before">Before</button><div class="desk-tree" role="tree" aria-label="Files" id="tree"></div>
     <button id="after">After</button>`,
    TREE,
  );
  const at = () => page.evaluate(() => document.activeElement?.textContent);
  const press = async (...keys: string[]) => {
    for (const key of keys) await page.keyboard.press(key);
    return at();
  };
  await page.locator("#before").focus();
  expect(await press("Tab")).toBe("packages");
  expect(await press("ArrowRight", "ArrowDown")).toBe("ui");
  // Every row is another element now; the browser alone would give the focus to the page.
  await page.evaluate(() => (window as unknown as { redraw(): void }).redraw());
  await expect.poll(at).toBe("ui");
  expect(await press("s")).toBe("specs");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("treeitem", { name: "desk", exact: true })).toBeVisible();
  expect(await at()).toBe("specs");
  expect(await press("ArrowRight", "ArrowLeft", "ArrowLeft")).toBe("specs");
  await expect(page.getByRole("treeitem", { name: "desk", exact: true })).toHaveCount(0);
  expect(await press("Tab")).toBe("After");
  // Back in, the chosen row has it.
  expect(await press("Shift+Tab")).toBe("specs");
  await expect(page.getByRole("treeitem", { name: "specs" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("a finder opens over the page at once with its field ready, and Escape closes it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await open(page, `<button id="open">Find</button>${MARKUP}`);
  const finder = page.locator("dialog.desk-finder");
  await expect(finder).toBeHidden();
  await page.locator("#open").focus();
  await page.evaluate(() => document.querySelector<HTMLDialogElement>(".desk-finder")?.showModal());
  expect(await finder.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
  await expect(page.getByRole("combobox", { name: "Search" })).toBeFocused();
  // Near the top and in the middle, over the page dimmed.
  const [box] = await boxes(page, "dialog.desk-finder");
  expect(box).toMatchObject({ x: 80, y: 72, width: 640 });
  expect(
    await finder.evaluate((el) => getComputedStyle(el, "::backdrop").backgroundColor),
  ).not.toBe("rgba(0, 0, 0, 0)");
  // The lit row has another surface than the box, and the pointer's another than both.
  const lit = await style(page, '.desk-finder-row[aria-selected="true"]', "background-color");
  expect(lit).not.toBe(await style(page, "dialog.desk-finder", "background-color"));
  await page.keyboard.press("Escape");
  await expect(finder).toBeHidden();
  await expect(page.locator("#open")).toBeFocused();
});

test("a person is round and an agent has corners, at every size", async ({ page }) => {
  const sizes = ["is-xs", "is-sm", "", "is-lg"];
  const marks = sizes.map(
    (size) =>
      `<span class="desk-avatar ${size}">M</span><span class="desk-avatar is-agent ${size}">S</span>`,
  );
  await open(page, marks.join(""));
  const all = await boxes(page, ".desk-avatar");
  expect(all.map((box) => box.width)).toEqual([20, 20, 24, 24, 32, 32, 44, 44]);
  for (const box of all) expect(box.height).toBe(box.width);
  for (const [i, size] of [20, 24, 32, 44].entries()) {
    const radius = await page
      .locator(".desk-avatar.is-agent")
      .nth(i)
      .evaluate((el) => getComputedStyle(el).borderTopLeftRadius);
    expect(radius).toBe(`${size / 4}px`);
  }
});

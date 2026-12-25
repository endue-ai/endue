import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { pageOf } from "../src/eris-make/page";
import { fill } from "../src/eris-make/templates";
import { openAgentWindow, openShell, step } from "./shell-helpers";

// The answer parts of the design system (ADR 0895): in an app's page, from the markup the guide
// says to copy, and among Eris's words in a conversation they look as they do in her place, so an
// app and her answers are one family; in a narrow page they fold; the example's follow a control;
// and a page Eris makes has them.
test.use({ viewport: { width: 1280, height: 1600 } });

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
/** Every part as the guide writes it, in its order. */
const MARKUP = [...read("docs/design/answers.md").matchAll(/^```html\n([\s\S]*?)^```/gm)]
  .map((block) => block[1])
  .join("\n");
/** The kit's answer classes: what a part is made of. A button in one is the page's or the shell's. */
const KIT = ["answer.css", "answer-figures.css", "answer-controls.css"]
  .flatMap((name) => [...read(`packages/ui/src/${name}`).matchAll(/\.(desk-[\w-]+)/g)])
  .map((found) => found[1] ?? "")
  .filter((name, i, all) => name !== "desk-btn" && all.indexOf(name) === i);

const saved = [6097, 12411, 18950].map((value, i) => ({ title: `Year ${i + 1}`, value }));
/** The guide's parts as a brain gives them, in two answers: one holds twelve. */
const ANSWERS = [
  [
    { type: "lead", text: "Save 500 a month and you have 18,950 in three years." },
    {
      ...{ type: "stat", label: "In three years", value: 18950, unit: "USD", trend: "up" },
      note: "950 of it is interest.",
    },
    {
      type: "stats",
      items: [
        { label: "Paid in", value: 18000, unit: "USD", trend: "flat" },
        { label: "Interest", value: 950, unit: "USD" },
      ],
    },
    {
      type: "rows",
      items: [
        { label: "Rate", value: "3.5% a year" },
        { label: "Months", value: 36 },
      ],
    },
    { type: "list", items: ["Take money out any day", "Paid every month"] },
    {
      type: "compare",
      items: [
        {
          ...{ title: "Savings account", best: true },
          points: ["Take money out any day", "3.5% a year"],
        },
        { title: "Fixed deposit", points: ["Locked until the end", "4.1% a year"] },
      ],
    },
    {
      ...{ type: "table", columns: ["Year", "Saved"] },
      rows: [
        ["1", 6097],
        ["2", 12411],
      ],
    },
    {
      ...{ type: "chart", kind: "bar", unit: "USD", highlight: "Year 3", entries: saved },
      source: "At 3.5% a year, paid every month.",
    },
    {
      type: "timeline",
      items: [
        { title: "Stand-up", start: "09:00", end: "10:00" },
        { title: "Free", start: "11:00", end: "13:00", kind: "free" },
      ],
    },
    { type: "progress", label: "Saved", value: 9, max: 36, unit: "months" },
    {
      ...{ type: "slider", name: "monthly", label: "Each month", unit: "USD" },
      ...{ value: 500, min: 100, max: 2000, step: 100 },
    },
    { type: "stepper", name: "years", label: "Years", value: 3, min: 1, max: 10 },
  ],
  [
    {
      type: "checklist",
      items: [{ text: "Open the account", done: true }, { text: "Set up the monthly transfer" }],
    },
    {
      type: "steps",
      items: [
        { title: "Choose a bank" },
        { title: "Open the account", text: "Bring an ID, or use the bank's app." },
        { title: "Set up the transfer", text: "The day after payday." },
      ],
    },
    { type: "choices", items: ["Three years", "Five years"] },
    { type: "actions", items: [{ title: "Remind me on payday", say: "Remind me" }] },
    {
      type: "tabs",
      items: [
        { title: "Savings", blocks: [{ type: "list", items: ["3.5% a year"] }] },
        { title: "Deposit", blocks: [{ type: "list", items: ["4.1% a year"] }] },
      ],
    },
  ],
];

/** The guide's parts in a page of the kit's sheets, `width` wide, its chart and slider in order. */
async function openPage(page: Page, width: number): Promise<void> {
  await page.route("**/answer-kit.html", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en"><title>Answers</title>
        <link rel="stylesheet" href="/_desk/tokens.css" />
        <link rel="stylesheet" href="/_desk/base.css" />
        <main class="desk-answer" style="width: ${width}px">${MARKUP}</main>
        <script type="module">
          import { fillRange } from "/_desk/ui.js";
          fillRange(document.querySelector(".desk-range"));
          const chart = document.querySelector("desk-universal-view");
          chart.view = { type: "chart", options: { chart: "bar" } };
          chart.data = { entries: ${JSON.stringify(saved)} };
        </script>`,
    }),
  );
  await page.goto("/answer-kit.html");
  await expect(page.locator(".chart-bar")).toHaveCount(3);
}

/** Every move in `root` at its end; one that has none (an agent's star at work) goes on. */
const still = (page: Page, root: string) =>
  page.evaluate((within) => {
    for (const each of document.querySelector(within)?.getAnimations({ subtree: true }) ?? [])
      if (Number.isFinite(Number(each.effect?.getComputedTiming().endTime))) each.finish();
  }, root);

/** How an element looks; one without words of its own (an icon, a control) by its box alone. */
const SIZE = ["width", "height"];
const BOX = [
  ...["margin", "padding", "border-width", "border-radius", "box-shadow", "background-color"],
  ...["background-image", "opacity", "scale", "rotate"],
];
const TEXT = [
  ...["display", "gap", "color", "font-family", "font-size", "font-weight", "letter-spacing"],
  ...["line-height", "text-align", "text-decoration-line", "list-style-type", "white-space"],
  "overflow-wrap",
];

type Looks = Record<string, Record<string, string>>;
/**
 * The elements of the answers in `root`, each by the way down to it: the kit's classes of what holds
 * it and its own (its tag where it has none), with the state it is in.
 */
const looksIn = (page: Page, root: string): Promise<Looks> =>
  page.evaluate(
    ([within, kit, box, text]) => {
      const STATES = [
        ...["data-best", "data-done", "data-kind", "data-trend", "data-number", "data-at"],
        ...["aria-current", "aria-pressed", "aria-selected", "aria-expanded"],
      ];
      const ICON = ["svg", "desk-icon"];
      const nameOf = (el: Element) => {
        const classes = [...el.classList].filter((each) => kit.includes(each)).sort();
        const is = classes.map((each) => `.${each}`).join("");
        const states = STATES.filter((each) => el.hasAttribute(each));
        return [
          is || (ICON.includes(el.localName) ? "icon" : el.localName),
          ...states.map((each) => `[${each}="${el.getAttribute(each)}"]`),
          el.matches(":checked, :disabled") ? ":on" : "",
        ].join("");
      };
      const found: Record<string, Record<string, string>> = {};
      const walk = (el: Element, over: string) => {
        if ((el as HTMLElement).hidden) return;
        const at = `${over} ${nameOf(el)}`;
        const wordless = [...ICON, "input"].includes(el.localName);
        const style = getComputedStyle(el);
        found[at] ??= Object.fromEntries(
          (wordless ? box : [...box, ...text]).map((each) => [each, style.getPropertyValue(each)]),
        );
        if (!wordless && el.localName !== "desk-universal-view")
          for (const child of el.children) walk(child, at);
      };
      for (const answer of document.querySelectorAll(within))
        for (const part of answer.children) walk(part, "");
      return found;
    },
    [root, KIT, [...SIZE, ...BOX], TEXT] as const,
  );

/** What differs between two of them, but in the properties `apart`: "" when nothing does. */
function differences(ours: Looks, theirs: Looks, apart: readonly string[] = []): string {
  const off = Object.keys({ ...ours, ...theirs }).flatMap((at) => {
    const [a, b] = [ours[at], theirs[at]];
    if (!a || !b) return [`${at}: only ${a ? "hers" : "there"}`];
    return Object.keys(a)
      .filter((name) => !apart.includes(name) && a[name] !== b[name])
      .map((name) => `${at} { ${name}: ${a[name]} | ${b[name]} }`);
  });
  return off.join("\n");
}

/** Every part in her place, each as the guide has it: on the second step, the first choice picked. */
async function herPlace(page: Page): Promise<{ looks: Looks; width: number }> {
  const looks: Looks = {};
  let width = 0;
  const place = page.locator(".eris-answers");
  for (const blocks of ANSWERS) {
    await page.evaluate(
      (parts) =>
        window.__shell.desk.runtime.commands.run("desk.eris.card", { seconds: 120, blocks: parts }),
      blocks,
    );
    await step(page, 400);
    if (await place.locator(".desk-steps").count()) {
      await place.locator(".desk-steps-next").click();
      await place.locator('[data-part="choices"] .desk-chip').first().click();
    }
    await page.mouse.move(2, 2);
    await still(page, ".eris-answers");
    Object.assign(looks, await looksIn(page, ".eris-answers .desk-answer"));
    width = await place.locator(".desk-answer").evaluate((el) => el.clientWidth);
  }
  return { looks, width };
}

test("a part in an app's page, as the guide writes it, looks as it does in Eris's place", async ({
  page,
}) => {
  await openShell(page, "?lang=en");
  const { looks, width } = await herPlace(page);
  expect(Object.keys(looks).length).toBeGreaterThan(90);
  await openPage(page, width);
  await still(page, "body");
  expect(differences(looks, await looksIn(page, ".desk-answer"))).toBe("");
});

test("a part among her words in a conversation looks as it does in her place", async ({ page }) => {
  await openShell(page, "?lang=en&endue=signed-in");
  const { looks } = await herPlace(page);
  await page.locator(".eris-answers .ea-fold").click();
  await openAgentWindow(page, '.sidebar [data-endue-agent="ag_sample0000000000000000001"]');
  const view = page.locator('[data-endue-agent-view="ag_sample0000000000000000001"]');
  await expect(view.locator(".thread-bubble").first()).toBeVisible();
  await page.evaluate(() => window.__shell.bridge.fake.thread.hold());
  await view.getByRole("textbox").last().fill("How much?");
  await page.keyboard.press("Enter");
  await step(page, 200);
  for (const blocks of ANSWERS)
    await page.evaluate(
      (words) => window.__shell.bridge.fake.thread.held()?.delta(words),
      `Here it is.\n\n\`\`\`part\n${JSON.stringify(blocks)}\n\`\`\`\n\n`,
    );
  await step(page, 200);
  const said = view.locator(".thread-run .desk-answer");
  await expect(said).toHaveCount(2);
  await said.last().locator(".desk-steps-next").click();
  await said.last().locator('[data-part="choices"] .desk-chip').first().click();
  await page.mouse.move(2, 2);
  await still(page, ".thread-run");
  // A conversation is another width than her place, and what is sized by it is too.
  const there = await looksIn(page, ".thread-run .desk-answer");
  expect(differences(looks, there, [...SIZE, "margin"])).toBe("");
});

test("in a narrow page numbers keep their line, options stack and only a table scrolls sideways", async ({
  page,
}) => {
  for (const width of [320, 240]) {
    await openPage(page, width);
    const wide = await page.locator(".desk-answer").evaluate((answer) =>
      [...answer.querySelectorAll<HTMLElement>("*")]
        // A closed step's text is not there to see, and a table and a row of tabs scroll.
        .filter((el) => !el.closest("[inert], .desk-answer-table, [role=tablist], svg"))
        .filter((el) => el.getBoundingClientRect().right > answer.getBoundingClientRect().right + 1)
        .map((el) => el.className || el.localName),
    );
    // What reaches past the words on purpose: a row's hover surface and the chart's button.
    const past = ["desk-tick-row", "desk-row desk-step-name", "desk-icon-btn desk-figure-switch"];
    expect(
      wide.filter((name) => !past.includes(name)),
      `${width}px`,
    ).toEqual([]);
    const lines = await page
      .locator(".desk-number-value")
      .evaluateAll((all) =>
        all.map((el) => el.clientHeight / Number.parseFloat(getComputedStyle(el).lineHeight)),
      );
    if (width === 320) for (const count of lines) expect(count).toBeLessThan(1.5);
    const [first, second] = await page
      .locator(".desk-option")
      .evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().top)));
    if (width === 240) expect(second).toBeGreaterThan((first ?? 0) + 40);
  }
});

test("the example's sentence, numbers and chart follow its controls, in either scheme", async ({
  page,
}) => {
  await page.goto("/design-system.html?answer");
  await page.waitForFunction(() => window.__desk !== undefined);
  await page.evaluate(() => window.__desk.runtime.apps?.ready);
  const app = page.frameLocator('[data-surface="example.hello-answer"] iframe');
  const lead = app.locator(".desk-lead");
  await expect(lead).toHaveText("Save 500 a month and you have 18,950 in 3 years.");
  await expect(app.locator(".chart-tag")).toHaveText("Year 318,950USD");
  await app
    .locator(".chart-bar")
    .first()
    .evaluate((bar) => bar.setAttribute("data-was", "here"));
  await app.locator(".desk-range").focus();
  for (let i = 0; i < 5; i += 1) await page.keyboard.press("ArrowRight");
  await expect(lead).toHaveText("Save 1,000 a month and you have 37,900 in 3 years.");
  await expect(app.locator(".desk-range")).toHaveAttribute("style", /--at: 0\.4737/);
  // The chart is the one there was: its marks moved to the new values.
  await expect(app.locator(".chart-bar").first()).toHaveAttribute("data-was", "here");
  await app.getByRole("button", { name: "More years" }).click();
  await expect(app.locator(".chart-bar")).toHaveCount(4);
  await expect(app.locator(".chart-col[data-lit]")).toHaveCount(1);
  await expect(app.locator(".chart-tag")).toContainText("Year 4");
  // The wells and the words follow the scheme, as every token does.
  const well = app.locator(".desk-well").first();
  await expect(well).toHaveCSS("background-color", "rgb(35, 33, 30)");
  await page.evaluate(() => window.__desk.runtime.commands.run("desk.theme.light"));
  await expect(app.locator("html")).toHaveAttribute("data-scheme", "light");
  await expect(well).not.toHaveCSS("background-color", "rgb(35, 33, 30)");
  await expect(lead).toHaveCSS("color", "rgb(24, 23, 26)");
});

test("a page Eris makes has the parts: a slider fills by itself, and a chart is as high as its window", async ({
  page,
}) => {
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(String(error)));
  const show = async (name: string, parts: { html: string; css?: string; js?: string }) => {
    await page.route(`**/${name}.html`, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: pageOf({ title: name, lang: "ko", ...parts }),
      }),
    );
    await page.goto(`/${name}.html`);
  };
  // What a model writes: the markup, and a script that sets the slider later, saying so in words.
  await show("made", {
    html: `<main class="desk-answer"><div class="desk-control"><div class="desk-control-head">
      <span class="desk-control-label">인원</span><output class="desk-control-value" id="said">2</output></div>
      <input class="desk-range" id="guests" type="range" min="0" max="8" value="2" /></div></main>`,
    js: `const more = document.createElement("input");
      Object.assign(more, { type: "range", className: "desk-range", id: "later", value: "50" });
      document.querySelector("main").append(more);
      window.set = (n) => { guests.value = n; said.textContent = n; };`,
  });
  const at = (id: string) =>
    page.locator(id).evaluate((el) => (el as HTMLElement).style.getPropertyValue("--at"));
  await expect.poll(() => at("#guests")).toBe("0.2500");
  await expect.poll(() => at("#later")).toBe("0.5000");
  await page.evaluate(() => (window as unknown as { set(n: number): void }).set(8));
  await expect.poll(() => at("#guests")).toBe("1.0000");
  await page.locator("#guests").focus();
  await page.keyboard.press("Home");
  await expect.poll(() => at("#guests")).toBe("0.0000");

  const chart = fill(
    "chart",
    {
      entries: [3, 5, 9].map((value, i) => ({ label: "월화수"[i], value })),
      ...{ unit: "mm", source: "기상청 12월 22일 09:00", highlight: "수" },
    },
    "이번 주 비",
    "ko",
  );
  await show("rain", chart);
  await expect(page.locator(".chart-tag")).toHaveText("수9mm");
  const plot = page.locator(".chart-plot");
  for (const height of [360, 720]) {
    await page.setViewportSize({ width: 560, height });
    const [tall, over] = await Promise.all([
      plot.evaluate((el) => el.clientHeight),
      page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
    ]);
    expect(tall).toBe(height - 128);
    expect(over).toBeLessThanOrEqual(0);
  }
  expect(failures).toEqual([]);
});

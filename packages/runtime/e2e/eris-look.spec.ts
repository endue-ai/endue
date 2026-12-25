import { expect, type Locator, type Page, test } from "@playwright/test";
import { openAgentWindow, openShell, step } from "./shell-helpers";

// The look of her answers (ADR 0894), at the app's 1280×800: the x a chart is about is lit with a
// tag over it, whole on the plot; bars are slim and stand on the zero line; steps open in place;
// what is drawn over the kit's checks and slider gives way to them in forced colours.
test.use({ viewport: { width: 1280, height: 800 } });

const show = async (page: Page, blocks: unknown[]) => {
  await page.evaluate(
    (parts) =>
      window.__shell.desk.runtime.commands.run("desk.eris.card", {
        title: "이번 주 비",
        seconds: 120,
        blocks: parts,
      }),
    blocks,
  );
  await step(page, 100);
};
const box = async (at: Locator) => {
  const found = await at.boundingBox();
  if (!found) throw new Error("no box");
  return { ...found, right: found.x + found.width, bottom: found.y + found.height };
};
const week = (values: number[]) =>
  values.map((value, i) => ({ title: "월화수목금토일"[i], value }));
const rain = (values: number[], more = {}) => [
  { type: "chart", kind: "bar", unit: "mm", entries: week(values), ...more },
];

test("the x an answer is about is lit, its tag right over it and whole on the plot at both ends", async ({
  page,
}) => {
  await openShell(page, "?lang=ko");
  const chart = page.locator(".eris-answers desk-universal-view");
  const tag = chart.locator(".chart-tag");
  for (const [at, name] of [
    [0, "월"],
    [2, "수"],
    [6, "일"],
  ] as const) {
    const values = [7, 5, 9, 4, 1, 0, 8];
    await show(page, rain(values, { highlight: name }));
    await expect(tag).toHaveText(`${name}${values[at]}mm`);
    await expect(chart.locator(".chart-col[data-lit]")).toHaveCount(1);
    await tag.evaluate((el) => Promise.all(el.getAnimations().map((each) => each.finished)));
    const [plot, lit, said] = await Promise.all([
      box(chart.locator(".chart-plot")),
      box(chart.locator(".chart-col[data-lit] .chart-bar")),
      box(tag),
    ]);
    expect(said.x).toBeGreaterThanOrEqual(plot.x - 0.5);
    expect(said.right).toBeLessThanOrEqual(plot.right + 0.5);
    // Over the bar's end, clear of it; the bar is slim and stands on the plot's foot.
    expect(lit.y - said.bottom).toBeCloseTo(8, 0);
    expect(lit.width).toBeLessThanOrEqual(24);
    expect(lit.bottom).toBeCloseTo(plot.bottom, 0);
    expect(said.x).toBeLessThan(lit.x + lit.width / 2);
    expect(said.right).toBeGreaterThan(lit.x + lit.width / 2);
  }
  // The others step back to one grey, and take the colour while they are pointed at.
  const fill = (n: number) =>
    chart
      .locator(".bar")
      .nth(n)
      .evaluate((el) => getComputedStyle(el).fill);
  const [grey, lit] = [await fill(0), await fill(6)];
  expect(grey).not.toBe(lit);
  await chart.locator(".chart-col").first().hover();
  await expect.poll(() => fill(0)).toBe(lit);
  await expect.poll(() => fill(6)).toBe(grey);
  await expect(tag).toHaveText("월7mm");
});

test("other values glide in the chart there is; under reduced motion they stand there at once", async ({
  page,
}) => {
  await openShell(page, "?lang=ko");
  await show(page, rain([3, 5, 9]));
  const chart = page.locator(".eris-answers desk-universal-view");
  const moving = () =>
    chart.evaluate((el) =>
      (el.shadowRoot?.getAnimations() ?? [])
        .filter((each) => each.effect?.getComputedTiming().duration !== 0)
        .map((each) => (each as CSSTransition).transitionProperty ?? "rise"),
    );
  const settled = () =>
    chart.evaluate((el) => {
      for (const each of el.shadowRoot?.getAnimations() ?? []) each.finish();
    });
  await settled();
  await chart
    .locator(".chart-bar")
    .first()
    .evaluate((el) => el.setAttribute("data-was", "here"));
  const change = (values: number[]) =>
    page.evaluate(
      (block) =>
        window.__shell.desk.runtime.commands.run("desk.eris.card.update", {
          set: [{ index: 0, block }],
        }),
      rain(values)[0],
    );
  await change([9, 5, 3]);
  expect(await moving()).toContain("height");
  await expect(chart.locator(".chart-bar").first()).toHaveAttribute("data-was", "here");
  await settled();
  const [first, plot] = [
    await box(chart.locator(".chart-bar").first()),
    await box(chart.locator(".chart-plot")),
  ];
  expect(first.height / plot.height).toBeCloseTo(0.9, 1);
  await page.evaluate(() => window.__shell.desk.runtime.commands.run("desk.theme.motion"));
  await expect(page.locator("html")).toHaveAttribute("data-motion", "reduce");
  await change([1, 2, 10]);
  expect(await moving()).toEqual([]);
});

test("a step opens in place with its text, and the one before it closes", async ({ page }) => {
  await openShell(page, "?lang=ko");
  await show(page, [
    {
      type: "steps",
      items: [
        { title: "회의 창 열기", text: "회의 앱에서 회의에 들어갑니다." },
        { title: "공유 누르기", text: "아래 막대의 공유 버튼을 누릅니다." },
      ],
    },
  ]);
  const answer = page.locator(".eris-answers");
  const texts = answer.locator(".desk-step-text");
  const heights = () => texts.evaluateAll((all) => all.map((el) => Math.round(el.clientHeight)));
  expect((await heights())[1]).toBe(0);
  await answer.getByRole("button", { name: "다음", exact: true }).click();
  await expect.poll(heights).toEqual([0, expect.any(Number)]);
  await expect.poll(async () => ((await heights())[1] ?? 0) > 16).toBe(true);
  // A press on a step's name goes there too, by the keys as well.
  await answer.getByRole("button", { name: "회의 창 열기" }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(async () => ((await heights())[0] ?? 0) > 16).toBe(true);
});

test("in forced colours the kit's own check and the engine's slider are what the person sees", async ({
  page,
}) => {
  await openShell(page, "?lang=ko");
  await show(page, [
    { type: "slider", name: "n", label: "인원", value: 2, min: 0, max: 8 },
    { type: "checklist", items: [{ text: "달걀", done: true }] },
  ]);
  const answer = page.locator(".eris-answers");
  const [check, drawn] = [answer.locator(".desk-check"), answer.locator(".desk-tick")];
  await expect(check).toHaveCSS("opacity", "0");
  await expect(drawn).toBeVisible();
  await expect(answer.locator(".desk-range")).toHaveCSS("appearance", "none");
  await page.emulateMedia({ forcedColors: "active" });
  await expect(check).toHaveCSS("opacity", "1");
  await expect(drawn).toBeHidden();
  await expect(answer.locator(".desk-range")).toHaveCSS("appearance", "auto");
});

test("in a window of its own sums of eight digits keep their line, and a third number its row", async ({
  page,
}) => {
  await openShell(page, "?lang=ko");
  await show(page, [
    { type: "stat", label: "만기에 받는 돈", value: 32733056, unit: "원", trend: "up" },
    {
      type: "stats",
      items: [
        { label: "원금", value: 30000000, unit: "원" },
        { label: "이자", value: 2733056, unit: "원" },
        { label: "기간", value: 60, unit: "개월" },
      ],
    },
  ]);
  const lines = (root: Locator) =>
    root
      .locator(".desk-number-value")
      .evaluateAll((all) =>
        all.map((el) =>
          Math.round(el.clientHeight / Number.parseFloat(getComputedStyle(el).lineHeight)),
        ),
      );
  const tops = (root: Locator) =>
    root
      .locator(".desk-numbers > *")
      .evaluateAll((all) =>
        all.map((el) =>
          Math.round(el.getBoundingClientRect().top - (all[0]?.getBoundingClientRect().top ?? 0)),
        ),
      );
  const place = page.locator(".eris-answers");
  expect(await lines(place)).toEqual([1, 1, 1, 1]);
  expect(await tops(place)).toEqual([0, 0, 0]);
  await place.locator(".ea-grip").focus();
  await page.keyboard.press("Enter");
  const out = page.locator(".ea-float");
  await expect(out).toBeVisible();
  expect(await lines(out)).toEqual([1, 1, 1, 1]);
  const [first, second, third] = await tops(out);
  expect([first, second]).toEqual([0, 0]);
  expect(third).toBeGreaterThan(40);
  const [row, last] = [
    await box(out.locator(".desk-numbers")),
    await box(out.locator(".desk-numbers > *").last()),
  ];
  expect(last.width).toBeCloseTo(row.width, 0);
});

// A conversation draws her words anew with every one that comes, a part among them too (ADR 0891):
// its marks must not rise again each time, and short words must not squeeze it.
test("a part in a conversation stands still while the words come, as wide as an answer", async ({
  page,
}) => {
  await openShell(page, "?lang=ko&endue=signed-in");
  await openAgentWindow(page, '.sidebar [data-endue-agent="ag_sample0000000000000000001"]');
  const view = page.locator('[data-endue-agent-view="ag_sample0000000000000000001"]');
  await expect(view.locator(".thread-bubble").first()).toBeVisible();
  await page.evaluate(() => window.__shell.bridge.fake.thread.hold());
  await view.getByRole("textbox").last().fill("비 와?");
  await page.keyboard.press("Enter");
  await step(page, 200);
  const say = async (text: string) => {
    await page.evaluate((more) => window.__shell.bridge.fake.thread.held()?.delta(more), text);
    await step(page, 100);
  };
  const part = JSON.stringify({
    type: "chart",
    kind: "bar",
    highlight: "수",
    entries: week([3, 5, 9]),
  });
  await say(`네.\n\n\`\`\`part\n${part}\n\`\`\`\n\n`);
  const chart = view.locator(".thread-run desk-universal-view");
  await expect(chart.locator(".chart-bar")).toHaveCount(3);
  for (const word of ["수요일에", " 가장", " 많아요."]) {
    await say(word);
    const running = await chart.evaluate(
      (el) =>
        (el.shadowRoot?.getAnimations() ?? []).filter(
          (each) => Number(each.effect?.getComputedTiming().activeDuration) > 0,
        ).length,
    );
    expect(running).toBe(0);
    const [plot, lit] = [
      await box(chart.locator(".chart-plot")),
      await box(chart.locator(".chart-bar").nth(2)),
    ];
    expect(lit.height / plot.height).toBeCloseTo(0.9, 1);
    expect(plot.width).toBeGreaterThan(300);
  }
});

// In the app's bundle the shell's and the kit's sheets come after her answers', on this page before
// them. What the look sets has to hold in both, or the app shows a popover's corners and the folded
// pill under an open answer, which it did.
test("the look holds when the kit's sheets come last, as they do in the app", async ({ page }) => {
  // Each sheet a style element of its own, to move the kit's.
  await openShell(page, "?modules=1&lang=ko");
  await show(page, rain([3, 5, 9], { highlight: "수" }));
  await show(page, [
    { type: "slider", name: "n", label: "인원", value: 2, min: 0, max: 8 },
    { type: "choices", items: ["A로 할게", "B로 할게"] },
    {
      type: "tabs",
      items: [
        {
          title: "오늘",
          blocks: [{ type: "steps", items: [{ title: "열기" }, { title: "닫기" }] }],
        },
        { title: "내일", blocks: [{ type: "text", text: "없음" }] },
      ],
    },
  ]);
  const looks = () =>
    page.evaluate(() => {
      const of = (selector: string, ...names: string[]) => {
        const el = document.querySelector(`.eris-answers ${selector}`.trim());
        const style = el && getComputedStyle(el);
        return `${selector}: ${names.map((name) => style?.getPropertyValue(name)).join(" ")}`;
      };
      const place = document.querySelector(".eris-answers");
      const own = place && getComputedStyle(place);
      return [
        `place: ${own?.borderRadius} ${own?.zIndex} ${own?.boxShadow} ${own?.padding}`,
        of(".ea-pill", "display"),
        of(".ea-fold", "width", "height"),
        of(".ea-dot", "width", "height", "background-color"),
        of(".desk-chip", "height", "background-color", "color", "box-shadow", "font-size"),
        of("[role=tablist]", "padding", "background-color"),
        of(".segment.is-selected", "background-color", "color", "border-color", "box-shadow"),
        of(".segment:not(.is-selected)", "background-color", "color", "border-radius", "height"),
        of(".desk-step-name", "height", "padding", "gap", "white-space"),
        of(".desk-steps-next", "padding"),
      ];
    });
  const before = await looks();
  // Every one of them is drawn: what is not there would look the same in both.
  expect(before.join("\n")).not.toContain("undefined");
  expect(before[0]).toContain("20px");
  expect(before[1]).toBe(".ea-pill: none");
  const moved = await page.evaluate(() => {
    const kit = [...document.querySelectorAll<HTMLStyleElement>("style[data-vite-dev-id]")].filter(
      (sheet) => /\/shell\/[\w-]+\.css$/.test(sheet.dataset.viteDevId ?? ""),
    );
    document.head.append(...kit);
    return kit.length;
  });
  expect(moved).toBeGreaterThan(2);
  expect(await looks()).toEqual(before);
});

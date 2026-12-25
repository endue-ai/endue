import { expect, test } from "@playwright/test";
import { openShell, step } from "./shell-helpers";

// Her answer card at the app's 1280×800 (ADR 0637, ADR 0875): desk.eris.card, as her brain calls it,
// shows a two-series chart in her answer place under her seat, inside the desk, with a line per
// series and a legend.
test.use({ viewport: { width: 1280, height: 800 } });

test("Eris's answer card draws a two-series chart in her answer place", async ({ page }) => {
  await openShell(page);
  await page.evaluate(() =>
    window.__shell.desk.runtime.commands.run("desk.eris.card", {
      title: "Rain this week",
      chart: {
        kind: "line",
        entries: [
          { title: "Mon", group: "Seoul", value: 3 },
          { title: "Mon", group: "Busan", value: 7 },
          { title: "Tue", group: "Seoul", value: 5 },
          { title: "Tue", group: "Busan", value: 2 },
        ],
      },
    }),
  );
  await step(page, 100);
  const seen = await page.evaluate(() => {
    const card = document.querySelector<HTMLElement>(".eris-answers");
    const chart = card?.querySelector("desk-universal-view");
    const root = chart?.shadowRoot;
    const box = card?.getBoundingClientRect();
    const lines = root ? [...root.querySelectorAll(".chart-lines path")] : [];
    return {
      title: card?.querySelector(".ea-title")?.textContent ?? null,
      lines: lines.map((line) => line.getAttribute("class")),
      colours: lines.map((line) => getComputedStyle(line).stroke),
      legend: root
        ? [...root.querySelectorAll(".chart-legend-name")].map((n) => n.textContent)
        : [],
      inside: !!box && box.left >= 0 && box.top >= 0 && box.right <= 1280 && box.bottom <= 800,
      tall: box?.height ?? 0,
    };
  });
  expect(seen.title).toBe("Rain this week");
  expect(seen.lines).toEqual(["line series-1", "line series-2"]);
  // Each series has its own colour from the theme's chart tokens.
  expect(new Set(seen.colours).size).toBe(2);
  expect(seen.legend).toEqual(["Seoul", "Busan"]);
  expect(seen.inside).toBe(true);
  expect(seen.tall).toBeGreaterThan(100);
});

// A chart that is read and pressed (ADR 0887): a value axis beside the plot, the values of the x
// position under the pointer said over it, a press that picks the position, and the same values as
// a table at a press of Table.
test("a chart in her answer says a pointed position's values, keeps a picked one and turns to a table", async ({
  page,
}) => {
  await openShell(page);
  await page.evaluate(() =>
    window.__shell.desk.runtime.commands.run("desk.eris.card", {
      title: "Rain this week",
      seconds: 120,
      chart: {
        kind: "line",
        unit: "mm",
        source: "KMA, 22 Dec 09:00",
        entries: [
          { title: "Mon", group: "Seoul", value: 3 },
          { title: "Mon", group: "Busan", value: 7 },
          { title: "Tue", group: "Seoul", value: 5 },
          { title: "Tue", group: "Busan", value: 2 },
          { title: "Wed", group: "Seoul", value: 6 },
          { title: "Wed", group: "Busan", value: 4 },
        ],
      },
    }),
  );
  await step(page, 100);
  const answer = page.locator(".eris-answers");
  const chart = answer.locator("desk-universal-view");
  await expect(chart.locator(".chart-tick")).toHaveText(["8", "6", "4", "2", "0"]);
  const cols = chart.locator(".chart-col");
  await expect(cols).toHaveCount(3);
  const tag = chart.locator(".chart-tag");
  await expect(tag).toBeHidden();
  await cols.nth(1).hover();
  await expect(tag).toHaveText("TueSeoul5mmBusan2mm");
  // The values' dots stand on the line, inside the plot, while the position is pointed at.
  const plot = await chart.locator(".chart-plot").boundingBox();
  const dots = cols.nth(1).locator(".chart-dot");
  await expect(dots).toHaveCount(2);
  for (const dot of await dots.all()) {
    await expect(dot).toHaveCSS("opacity", "1");
    const box = await dot.boundingBox();
    if (!plot || !box) throw new Error("the plot or a dot has no box");
    expect(box.y + box.height / 2).toBeGreaterThanOrEqual(plot.y);
    expect(box.y + box.height / 2).toBeLessThanOrEqual(plot.y + plot.height);
  }
  await cols.nth(1).click();
  await expect(cols.nth(1)).toHaveAttribute("aria-pressed", "true");
  // A dot on the plot's last edge leaves the chart nothing to scroll sideways, which would cut
  // its axis off.
  await cols.nth(2).hover();
  const body = chart.locator(".body");
  expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  // Picked, it stays said when the pointer has left the plot.
  await answer.locator(".desk-source").hover();
  await expect(tag).toHaveText("TueSeoul5mmBusan2mm");
  await expect(answer.locator(".desk-source")).toHaveText("KMA, 22 Dec 09:00");
  // The arrows move along the positions without paging her answers; Escape lets go of the pick.
  await cols.nth(1).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tag).toHaveText("WedSeoul6mmBusan4mm");
  await page.keyboard.press("Escape");
  await expect(cols.nth(1)).toHaveAttribute("aria-pressed", "false");
  await expect(answer).toBeVisible();
  await answer.locator(".desk-figure-switch").click();
  await expect(chart).toBeHidden();
  await expect(answer.locator(".desk-table tbody tr")).toHaveText(["Mon37", "Tue52", "Wed64"]);
});

// Her answer's parts where they are narrowest (ADR 0888; the design system's screen check): out in
// a window of its own, 360px wide, long Korean words and long numbers wrap inside their tile,
// option and cell, and nothing passes the window's edge or makes it scroll sideways.
test("her answer's parts hold in a window of their own, with long Korean words and long numbers", async ({
  page,
}) => {
  await openShell(page, "?lang=ko");
  await page.evaluate(() =>
    window.__shell.desk.runtime.commands.run("desk.eris.card", {
      title: "적금 계획과 노트북 비교를 한꺼번에 보여 주는 아주 긴 제목의 답",
      seconds: 120,
      blocks: [
        {
          type: "lead",
          text: "매달오십만원씩삼년동안모으면세후일천구백십이만원이됩니다그리고더모을수도있습니다.",
        },
        { type: "stat", label: "3년 뒤 받는 돈", value: 1234567890123456, unit: "원", trend: "up" },
        {
          type: "stats",
          items: [
            { label: "원금", value: 18000000000, unit: "원" },
            {
              label: "이자",
              value: "1,120,000,000,000",
              unit: "원",
              note: "세후기준으로계산한이자입니다",
            },
            { label: "기간", value: 36, unit: "개월" },
          ],
        },
        {
          type: "compare",
          items: [
            {
              title: "서울특별시강남구역삼동에서파는노트북",
              points: ["배터리가열여덟시간이나갑니다"],
              best: true,
            },
            { title: "B", points: ["https://example.com/a/very/long/address/that/does/not/break"] },
            { title: "C", points: ["가볍습니다"] },
          ],
        },
        {
          type: "chart",
          kind: "bar",
          unit: "걸음",
          source: "어느건강앱에서가져온걸음수이며기준시각은십이월이십이일오전아홉시입니다",
          entries: [
            { title: "월요일오전", group: "서울특별시강남구역삼동", value: 15000 },
            { title: "월요일오전", group: "부산광역시해운대구우동", value: 2500 },
          ],
        },
      ],
    }),
  );
  await step(page, 100);
  await page.locator(".eris-answers .ea-grip").focus();
  await page.keyboard.press("Enter");
  const answer = page.locator(".ea-float");
  await expect(answer).toBeVisible();
  expect((await answer.boundingBox())?.width).toBeLessThanOrEqual(360);
  await answer.evaluate((el) =>
    Promise.all(el.getAnimations({ subtree: true }).map((each) => each.finished)),
  );
  const past = await answer.evaluate((el) => {
    const edge = el.getBoundingClientRect();
    return [...el.querySelectorAll<HTMLElement>(".desk-answer *")]
      .filter((node) => {
        const box = node.getBoundingClientRect();
        return box.width > 0 && (box.right > edge.right + 1 || box.left < edge.left - 1);
      })
      .map((node) => node.className || node.tagName);
  });
  expect(past).toEqual([]);
  const body = answer.locator(".ea-float-body");
  expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  // The chart's own parts stay in the chart: its head with the unit and the names, its plot.
  const chart = answer.locator("desk-universal-view");
  const inside = await chart.evaluate((el) => {
    const edge = el.getBoundingClientRect();
    return [
      ...(el.shadowRoot?.querySelectorAll<HTMLElement>(".chart-head *, .chart-frame > *") ?? []),
    ]
      .filter((node) => {
        const box = node.getBoundingClientRect();
        return box.width > 0 && (box.right > edge.right + 1 || box.left < edge.left - 1);
      })
      .map((node) => node.getAttribute("class"));
  });
  expect(inside).toEqual([]);
});

// An answer put right in place (ADR 0890): a card whose one part does not read shows the others
// and says which it left out; `desk.eris.card.update` then sets, adds and takes out parts of the
// answer on screen. The parts that stay are the same elements, as the person left them, and a
// part added at the end settles in.
test("a card leaves out the part that does not read, and a change in place keeps the others as they are", async ({
  page,
}) => {
  await openShell(page, "?lang=ko");
  const shown = await page.evaluate(() =>
    window.__shell.desk.runtime.commands.run("desk.eris.card", {
      title: "브런치 장보기",
      seconds: 120,
      blocks: [
        { type: "lead", text: "브런치 장보기 목록입니다." },
        { type: "stepper", name: "guests", label: "인원", value: 2, min: 1, max: 8, unit: "명" },
        { type: "stat", label: "달걀" },
        { type: "checklist", items: [{ text: "달걀" }, { text: "우유" }] },
      ],
    }),
  );
  expect(shown).toMatchObject({
    shown: true,
    parts: ["lead", "stepper", "checklist"],
    dropped: [{ at: "blocks[2]", why: "blocks[2].value is needed." }],
  });
  await step(page, 100);
  const answer = page.locator(".eris-answers");
  const parts = answer.locator(".desk-answer > *");
  await expect(parts).toHaveCount(3);
  // The person counts a guest on and ticks a box, then Eris puts the answer right.
  await answer.getByRole("button", { name: "인원: 늘리기" }).click();
  await answer.locator(".desk-ticks input").first().check();
  await answer.evaluate((el) => {
    for (const part of el.querySelectorAll<HTMLElement>(".desk-answer > *"))
      part.dataset.was = "here";
  });
  const updated = await page.evaluate(() =>
    window.__shell.desk.runtime.commands.run("desk.eris.card.update", {
      set: [{ index: 0, block: { type: "lead", text: "인원에 맞춘 장보기 목록입니다." } }],
      append: [{ type: "stat", label: "달걀", value: "=guests * 2", unit: "개" }],
    }),
  );
  expect(updated).toEqual({
    updated: true,
    answer: 1,
    parts: ["lead", "stepper", "checklist", "stat"],
  });
  await expect(parts).toHaveCount(4);
  await expect(parts.nth(0)).toHaveText("인원에 맞춘 장보기 목록입니다.");
  // Set anew, the lead is a new element; the stepper and the checklist are the ones that were.
  expect(
    await parts.evaluateAll((all) => all.map((part) => (part as HTMLElement).dataset.was ?? "")),
  ).toEqual(["", "here", "here", ""]);
  await expect(answer.locator(".desk-stepper .desk-control-value")).toHaveText("3명");
  await expect(answer.locator(".desk-ticks input").first()).toBeChecked();
  // The added number reads the stepper where the person left it, and follows it on.
  const eggs = parts.nth(3).locator(".desk-number-value");
  await expect(eggs).toHaveText("6개");
  await expect(parts.nth(3)).toHaveAttribute("data-fresh", "");
  await answer.getByRole("button", { name: "인원: 늘리기" }).click();
  await expect(eggs).toHaveText("8개");
  // Taken out, a part goes and the rest stay.
  await page.evaluate(() =>
    window.__shell.desk.runtime.commands.run("desk.eris.card.update", { remove: [0] }),
  );
  await expect(parts).toHaveCount(3);
  await expect(answer.locator(".desk-stepper .desk-control-value")).toHaveText("4명");
  await expect(answer.locator(".desk-ticks input").first()).toBeChecked();
});

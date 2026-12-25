import { expect, test } from "@playwright/test";
import { openShell, step } from "./shell-helpers";

// A slider and a stepper in her answer (ADR 0889), at the app's 1280×800: the calc template's
// numbers and its chart over a range follow the controls at once, the arrows move the slider and
// not her answers, and the answer is as the person left it when they page back to it.
test.use({ viewport: { width: 1280, height: 800 } });

test("a slider and a stepper work her answer's numbers and its chart out again at once", async ({
  page,
}) => {
  await openShell(page, "?lang=ko");
  await page.evaluate(async () => {
    const { commands } = window.__shell.desk.runtime;
    await commands.run("desk.eris.card", { title: "먼저 한 답", text: "앞선 답입니다." });
    await commands.run("desk.eris.card", {
      title: "적금 계산",
      seconds: 200,
      template: "calc",
      data: {
        headline: "매달 넣는 돈과 기간을 바꿔 보세요.",
        inputs: [
          {
            name: "monthly",
            label: "매달 넣는 돈",
            value: 500000,
            min: 100000,
            max: 2000000,
            step: 100000,
            unit: "원",
          },
          { type: "stepper", name: "years", label: "기간", value: 3, min: 1, max: 10, unit: "년" },
        ],
        results: [{ label: "모은 돈", value: "=monthly * years * 12", unit: "원" }],
        chart: {
          kind: "bar",
          unit: "원",
          each: { name: "y", from: 1, to: "=years", unit: "년" },
          lines: [{ value: "=monthly * 12 * y" }],
        },
      },
    });
  });
  await step(page, 100);
  const answer = page.locator(".eris-answers");
  const stat = answer.locator('[data-part="stat"] .desk-number-value');
  await expect(stat).toHaveText("18,000,000원");
  const range = answer.locator(".desk-range");
  await expect(answer.locator(".desk-control-label").first()).toHaveText("매달 넣는 돈");

  // The arrows move the slider a step, and the number follows; her answers are not paged.
  await range.focus();
  await page.keyboard.press("ArrowRight");
  await expect(range).toHaveAttribute("aria-valuetext", "600,000 원");
  await expect(stat).toHaveText("21,600,000원");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(stat).toHaveText("14,400,000원");
  await expect(answer.locator(".ea-title")).toHaveText("적금 계산");

  // The stepper counts a year on: the chart draws its range again, a bar per year.
  const chart = answer.locator("desk-universal-view");
  await expect(chart.locator(".chart-col")).toHaveCount(3);
  const more = answer.getByRole("button", { name: "기간: 늘리기" });
  const was = () =>
    chart.locator(".chart-bar").evaluateAll((all) => all.map((el) => el.getAttribute("data-was")));
  await chart.locator(".chart-bar").evaluateAll((all) => {
    for (const el of all) el.setAttribute("data-was", "here");
  });
  await more.click();
  await expect(answer.locator(".desk-stepper .desk-control-value")).toHaveText("4년");
  await expect(stat).toHaveText("19,200,000원");
  await expect(chart.locator(".chart-col")).toHaveCount(4);
  // It is the same chart: the years there were move to where they stand now, and one joins them.
  expect(await was()).toEqual(["here", "here", "here", null]);
  await chart.locator(".chart-col").nth(3).hover();
  await expect(chart.locator(".chart-tag")).toHaveText("4년19,200,000원");
  // Its values as a table follow as well.
  await answer.getByRole("button", { name: "표" }).click();
  await expect(answer.locator(".desk-figure .desk-table tbody tr")).toHaveText([
    "1년4,800,000",
    "2년9,600,000",
    "3년14,400,000",
    "4년19,200,000",
  ]);

  // Nothing passes the answer's edge or makes it scroll sideways.
  const body = answer.locator(".ea-body");
  expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

  // Paged away from and back to, the answer is as the person left it.
  const dots = answer.locator(".ea-dot");
  await dots.nth(0).click();
  await expect(answer.locator(".ea-title")).toHaveText("먼저 한 답");
  await dots.nth(1).click();
  await expect(answer.locator(".ea-title")).toHaveText("적금 계산");
  await expect(range).toHaveJSProperty("value", "400000");
  await expect(answer.locator(".desk-stepper .desk-control-value")).toHaveText("4년");
  await expect(stat).toHaveText("19,200,000원");
});

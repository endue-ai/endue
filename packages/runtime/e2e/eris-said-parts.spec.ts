import { expect, type Page, test } from "@playwright/test";
import { openShell, step } from "./shell-helpers";

// A part she writes among her words (ADR 0891), at the app's 1280×800: a fence named part in her
// answer is drawn as a part of it while her words still come, the chart growing entry by entry,
// with no code on the desk at any moment (her turn's card and her conversation draw the same
// from her words: `said.test.ts`).
test.use({ viewport: { width: 1280, height: 800 } });

/** Hold Eris's next turn, say `text` on the talk line, and let it fly into her. */
async function tell(page: Page, text: string): Promise<void> {
  await page.evaluate(() => window.__shell.bridge.fake.holdTurn());
  await page.locator("#composer-input").focus();
  await page.keyboard.type(text);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await step(page, 800);
  await step(page, 600);
}

/** More of her answer, and the time her answer place takes to lay it out. */
async function say(page: Page, more: string): Promise<void> {
  await page.evaluate((delta) => window.__shell.bridge.fake.turn()?.answer(delta), more);
  await step(page, 120);
}

test("a part among her words is drawn as she writes it, and no code shows on the desk", async ({
  page,
}) => {
  await openShell(page, "?lang=ko");
  await tell(page, "이번 주 비 얼마나 와?");
  const answer = page.locator(".eris-answers");
  const parts = answer.locator(".desk-answer > *");
  const cols = answer.locator("desk-universal-view .chart-col");
  const code = page.locator(".eris-answers pre, .turn-card pre");

  await say(page, "이번 주 비입니다.\n");
  await expect(parts).toHaveCount(1);
  await expect(parts.first()).toHaveText("이번 주 비입니다.");

  // The fence opens: nothing of it is her words, and nothing of it is code.
  await say(page, "```pa");
  await expect(parts).toHaveCount(1);
  await say(page, 'rt\n{"type":"chart","kind":"bar","unit":"mm","entries":[');
  await expect(code).toHaveCount(0);

  // An entry shows once it is whole; the one she is still writing waits.
  await say(page, '{"title":"월","value":3},{"title":"화","val');
  await expect(parts).toHaveCount(2);
  await expect(cols).toHaveCount(1);
  // The chart grows where it is: the element, and the bar that came first, are the ones there were.
  await answer.evaluate((el) => {
    const chart = el.querySelector<HTMLElement>('.desk-answer > [data-part="chart"]');
    if (chart) chart.dataset.was = "here";
  });
  const bars = answer.locator("desk-universal-view .chart-bar");
  await bars.first().evaluate((el) => el.setAttribute("data-was", "here"));
  await say(page, 'ue":5},{"title":"수","value":6}');
  await expect(cols).toHaveCount(3);
  await expect(code).toHaveCount(0);
  await expect(parts.nth(1)).toHaveAttribute("data-was", "here");
  await expect(bars.first()).toHaveAttribute("data-was", "here");

  // The fence closes and her words go on.
  await say(page, "]}\n```\n수요일이 가장 많아요.");
  await expect(parts).toHaveCount(3);
  await expect(parts.nth(1)).toHaveAttribute("data-was", "here");
  await expect(parts.nth(2)).toHaveText("수요일이 가장 많아요.");
  await expect(parts.nth(2)).toHaveAttribute("data-fresh", "");
  await cols.nth(2).hover();
  await expect(answer.locator("desk-universal-view .chart-tag")).toHaveText("수6mm");

  await page.evaluate(() => window.__shell.bridge.fake.turn()?.end());
  await step(page, 400);
  await expect(parts).toHaveCount(3);
  await expect(code).toHaveCount(0);
  // Her words are read aloud without the part: its fence is no sentence of hers.
  await expect(page.locator(".eris-said-text")).not.toContainText("entries");
});

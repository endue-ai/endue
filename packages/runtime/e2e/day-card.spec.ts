// The Today card (ADR 0813): it opens by itself once the desk has shown a while, with the day read
// from the person's own calendar, reminders and mail; a desk with nothing connected offers the
// connections instead.
import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell, step } from "./shell-helpers";

test.use({ viewport: DESK, timezoneId: "UTC" });

const CARD = 'section.surface[data-surface="endue.day"]';

/** Let the desk show long enough with no overlay, then wait for the card's look (every 2 s). */
async function settle(page: Page) {
  await step(page, 7_000);
  await expect(page.locator(CARD)).toBeVisible({ timeout: 6_000 });
}

test("the card opens by itself with today's events, what is due and the unread mail", async ({
  page,
}, info) => {
  await openShell(page, "?lang=ko&day=1");
  await settle(page);
  const card = page.frameLocator(`${CARD} iframe`);
  await expect(card.locator("#sources")).toHaveText(
    "Mac 캘린더 · 미리 알림 · 메시지에서 바로 가져왔어요",
  );
  const events = card.locator('[data-part="events"] .desk-list-title');
  await expect(events).toHaveText(["팀 스탠드업", "디자인 리뷰", "투자자 미팅 준비"]);
  await expect(card.locator('[data-part="events"] [data-check]')).toHaveText("겹치는 일정 없음");
  // By when each is due: the one for the whole day first, then by the hour.
  await expect(card.locator('[data-part="tasks"] .desk-list-meta')).toHaveText([
    "개인",
    "18:00까지",
  ]);
  await expect(card.locator('[data-part="messages"] .desk-list-title')).toHaveText([
    "금요일 점심 장소",
    "계약서 수정본 확인 요청",
  ]);
  await expect(card.locator("#morning")).toHaveText(
    "매일 아침 데스크를 열면 이 카드부터 보여 드려요.",
  );
  await page.screenshot({ path: info.outputPath("day-card-dark.png") });

  // It opened once today: closed, it stays closed.
  await page.evaluate(() => window.__shell.desk.runtime.apps?.unmount("endue.day"));
  await step(page, 7_000);
  await page.waitForTimeout(2_500);
  await expect(page.locator(CARD)).toHaveCount(0);
});

test("with nothing connected, each part offers its connection", async ({ page }, info) => {
  await openShell(page, "?lang=ko&day=empty");
  await settle(page);
  const card = page.frameLocator(`${CARD} iframe`);
  await expect(card.locator("#sources")).toHaveText(/아직 연결한 곳이 없어요/);
  await expect(card.locator("[data-connect]")).toHaveCount(3);
  await page.screenshot({ path: info.outputPath("day-card-empty.png") });
  await card.locator('[data-part="events"] [data-connect]').click();
  await expect(page.locator("[data-connector], .settings-connections").first()).toBeVisible();
});

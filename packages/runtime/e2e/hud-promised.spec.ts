import { expect, type Page, test } from "@playwright/test";

// What was promised in a call on her island (ADR 0951), as wide as the island opens: the rows under
// the subtitles, the question at the end with what it is about, and the countdown. Each fits the
// island, in Korean and with the longest words the desk hands over; its pictures are kept.
test.use({ viewport: { width: 660, height: 420 }, deviceScaleFactor: 2, locale: "ko-KR" });

declare global {
  interface Window {
    deskHud: { show(view: unknown): void };
  }
}

const base = { heard: "", line: "", follow: 0, choices: [], lang: "ko", ear: "hearing" };
const WORK = [
  { who: "약속 1", what: "40석 견적서 · 오늘까지", now: "뒤에서 초안 쓰는 중" },
  { who: "약속 2", what: "12월 29일 (화) 오전 10시 회의", now: "초대장 준비됨" },
];
const ASK = {
  ...base,
  ring: "asking",
  state: "회의가 끝났어요",
  line: "**회의에서 한 약속 2개를 미리 해 뒀어요.** 보낼까요?",
  facts: [
    { label: "견적서 40석 · 12개월", value: "15,120,000원" },
    { label: "회의 초대 · 12월 29일 (화) 10:00", value: "Sarah 외 1명" },
  ],
  answers: { id: "held:promised-send-1", yes: "둘 다 보내기", no: "먼저 볼게요" },
};

async function island(page: Page, view: unknown) {
  await page.goto("/apps/endue.eris/ui/hud.html?lang=ko");
  await page.waitForFunction(() => Boolean(window.deskHud));
  await page.evaluate((v) => window.deskHud.show(v), view);
  await expect(page.locator("#hud")).toBeVisible();
  // Its words come up in turn (hud-turn.css): measured and kept once they all have.
  await page.waitForTimeout(700);
}

/** Every text on the island is inside it, and none lies over another. */
const spills = (page: Page) =>
  page.evaluate(() => {
    const hud = document.querySelector("#hud")?.getBoundingClientRect();
    const parts = [...document.querySelectorAll("#hud-body > *:not([hidden])")];
    const boxes = parts.map((el) => ({ id: el.id, box: el.getBoundingClientRect() }));
    const out = boxes.filter(({ box }) => !hud || box.left < hud.left || box.right > hud.right + 1);
    const over = boxes.filter(({ box }, i) => {
      const next = boxes[i + 1]?.box;
      return (
        next &&
        box.height > 0 &&
        next.height > 0 &&
        box.bottom > next.top + 1 &&
        next.bottom > box.top + 1
      );
    });
    const wide = [...document.querySelectorAll("#hud *")].filter(
      (el) =>
        el.scrollWidth > el.clientWidth + 1 &&
        getComputedStyle(el).overflow === "visible" &&
        el.clientWidth > 0,
    );
    return [...out, ...over].map((b) => b.id).concat(wide.map((el) => el.id || el.className));
  });

test("the promises show under the subtitles, each with what is done now", async ({
  page,
}, info) => {
  await island(page, {
    ...base,
    ring: "subtitles",
    subtitles: {
      app: "화상회의",
      lines: [
        { who: "Sarah", text: "월요일까지 40석 견적을 보내 주실 수 있나요?", asked: "you" },
        { text: "네, 오늘 보낼게요.", mine: true },
      ],
    },
    work: WORK,
  });
  await expect(page.locator("#hud-work")).toBeVisible();
  await expect(page.locator("#hud-work > *")).toHaveCount(2);
  const [lines, work] = await Promise.all([
    page.locator("#hud-subtitles").boundingBox(),
    page.locator("#hud-work").boundingBox(),
  ]);
  expect(work?.y).toBeGreaterThanOrEqual((lines?.y ?? 0) + (lines?.height ?? 0) - 1);
  await page.screenshot({ path: info.outputPath("subtitles.png") });
  expect(await spills(page)).toEqual([]);
});

test("the question at the end says what goes, to whom, with its own two answers", async ({
  page,
}, info) => {
  await island(page, ASK);
  await expect(page.locator("#hud-state")).toHaveText("회의가 끝났어요");
  await expect(page.locator("#hud-facts li")).toHaveCount(2);
  await expect(page.locator("#hud-yes")).toHaveText("둘 다 보내기");
  await page.screenshot({ path: info.outputPath("ask.png") });
  expect(await spills(page)).toEqual([]);
});

test("longer words are cut in their row and move nothing else", async ({ page }, info) => {
  const long = "가나다라마바사아자차카타파하 ".repeat(12);
  await island(page, {
    ...ASK,
    line: `**${long}** 보낼까요?`,
    facts: Array(4).fill({ label: long, value: "1,234,567,890,000원" }),
    answers: { id: "a", yes: "Alles zusammen senden", no: "Zuerst selbst ansehen" },
  });
  await page.screenshot({ path: info.outputPath("long.png") });
  expect(await spills(page)).toEqual([]);
});

test("the seconds count down with one way out", async ({ page }, info) => {
  const at = Date.now() + 3000;
  await island(page, {
    ...base,
    ring: "working",
    state: "보내는 중",
    countdown: { at, length: 3000 },
    answers: { id: "b", no: "멈추기" },
  });
  await expect(page.locator("#hud-countdown .label")).toContainText("잠깐");
  await expect(page.locator("#hud-yes")).toBeHidden();
  await page.screenshot({ path: info.outputPath("countdown.png") });
  expect(await spills(page)).toEqual([]);
  await expect(page.locator("#hud-countdown .label")).toContainText("1초", { timeout: 4000 });
});

// An order she put in the cart of an app on the person's iPhone (ADR 0954).
test("the paying left to the person, and then the count to what they ordered", async ({
  page,
}, info) => {
  // Typed with Listening off: the strip says what she is at on the phone, and nothing comes down.
  const side = { working: 0, waiting: 0, gold: "#e8c98a", deep: "#d4a85f" };
  const typed = { ...base, side, ear: undefined, typed: true };
  const [what, now] = ["배달한끼에서 지난번 김치찌개 2인분 다시 담아 줘", "배달한끼에서 찾는 중"];
  const doing = {
    ...base,
    side,
    ear: undefined,
    rest: true,
    ring: "working",
    work: [{ what, now }],
  };
  await island(page, doing);
  await expect(page.locator("#hud-live-what")).toHaveText(now);
  await page.screenshot({ path: info.outputPath("doing.png") });
  await island(page, {
    ...typed,
    ring: "asking",
    line: "**담았어요. 21,000원, 35분 걸려요.**\n결제와 얼굴 인식은 제가 하지 않아요. 직접 눌러 주세요.",
    theirs: true,
  });
  await expect(page.locator("#hud-state")).toHaveText("답을 기다려요");
  // The price is no number to say back to her.
  await expect(page.locator("#hud-line .code")).toHaveCount(0);
  await expect(page.locator("#hud-talk")).toBeHidden();
  await page.screenshot({ path: info.outputPath("theirs.png") });
  expect(await spills(page)).toEqual([]);
  const length = 35 * 60_000;
  for (const [name, label] of [
    ["ordered", "김치찌개 도착"],
    ["ordered-long", "할매 묵은지 돼지고기 김치찌개 2인분 라면 사리 추가 도착 ".repeat(3)],
  ] as const) {
    await island(page, {
      ...base,
      side,
      ear: undefined,
      ring: "done",
      line: "주문됐어요. 도착하기 5분 전에 알려 드릴게요.",
      timers: [{ label, at: Date.now() + length, length }],
    });
    await expect(page.locator("#hud-state")).toHaveText("완료");
    await expect(page.locator("#hud-timers .left")).toHaveText(/^3[45]:\d\d$/);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
    expect(await spills(page)).toEqual([]);
  }
});

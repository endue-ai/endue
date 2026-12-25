import { expect, type Page, test } from "@playwright/test";

// Two Erises finding a time (ADR 0963) on the person's island, as wide as the island opens: what
// her Eris may tell, what the two say in two lines at most, the one time both people are asked
// about, and that it was made. Each fits, in Korean and in the longest words; its pictures are kept.
test.use({ viewport: { width: 660, height: 420 }, deviceScaleFactor: 2, locale: "ko-KR" });

declare global {
  interface Window {
    deskHud: { show(view: unknown): void };
  }
}

const base = {
  heard: "",
  line: "",
  follow: 0,
  choices: [],
  lang: "ko",
  side: { working: 0, waiting: 0, gold: "#e8c98a", deep: "#d4a85f" },
};
const MINE = { who: "내 Eris", mine: true as const };
const THEIRS = "지민의 Eris";
const SAID = [
  { ...MINE, text: "다음 주 저녁은 화 · 수 · 목이 비어요" },
  { who: THEIRS, text: "화는 안 되고, 수 · 목 7시가 좋아요" },
  { ...MINE, text: "그럼 수요일 7시, 성수로 할게요" },
];
const asks = (line: string) => ({
  ...base,
  ring: "asking",
  state: "답을 기다려요",
  line,
  answers: { id: "held:meet", yes: "허용", no: "허용 안 함" },
});
const saying = (state: string, lines: unknown[]) => ({
  ...base,
  ring: "working",
  state,
  ...(lines.length > 0 ? { subtitles: { app: THEIRS, lines } } : {}),
});
const MEETING = "지민 님의 Eris와 맞추는 중";

async function island(page: Page, view: unknown) {
  await page.goto("/apps/endue.eris/ui/hud.html?lang=ko");
  await page.waitForFunction(() => Boolean(window.deskHud));
  await page.evaluate((v) => window.deskHud.show(v), view);
  await expect(page.locator("#hud")).toBeVisible();
  // Its words come up in turn (hud-turn.css): measured and kept once they all have.
  await page.waitForTimeout(700);
}

/** Every text of the open island is inside it, and none lies over the next. */
const spills = (page: Page) =>
  page.evaluate(() => {
    const hud = document.querySelector("#hud")?.getBoundingClientRect();
    const parts = [...document.querySelectorAll("#hud-body > *:not([hidden])")]
      .map((el) => ({ id: el.id, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.height > 0);
    return parts
      .filter(({ box }, i) => {
        const next = parts[i + 1]?.box;
        const out =
          !hud || box.left < hud.left || box.right > hud.right + 1 || box.bottom > hud.bottom + 1;
        const over = next && box.bottom > next.top + 1 && next.bottom > box.top + 1;
        return out || over;
      })
      .map(({ id }) => id);
  });

for (const [name, line] of [
  ["consent", "지민 님의 Eris에게 물어볼까요? 비어 있는 저녁만 알려 줄게요."],
  ["both", "**12월 30일 (수) 저녁 7시, 성수.** 이렇게 잡을까요?"],
  ["friend", "하늘 님과 저녁, **12월 30일 (수) 7시, 성수.** 괜찮아요?"],
  // The longest place a friend's Eris may name (specs/bridge/v0/friends.schema.json).
  [
    "long",
    `**12월 30일 (수) 저녁 7시 30분, ${"가나다라마바 ".repeat(9).trim()}.** 이렇게 잡을까요?`,
  ],
] as const) {
  test(`asks the person with allow and not: ${name}`, async ({ page }, info) => {
    await island(page, asks(line));
    await expect(page.locator("#hud-state")).toHaveText("답을 기다려요");
    await expect(page.locator("#hud-yes")).toHaveText("허용");
    await expect(page.locator("#hud-no")).toHaveText("허용 안 함");
    await expect(page.locator("#hud-yes")).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
    expect(await spills(page)).toEqual([]);
    // What they say yes to is there to its last word.
    const cut = await page.locator("#hud-line").evaluate((el) => el.scrollHeight > el.clientHeight);
    expect(cut).toBe(false);
  });
}

test("says what the two say, the newest two lines, each with who", async ({ page }, info) => {
  for (const [name, lines] of [
    ["begun", []],
    ["free", SAID.slice(0, 1)],
    ["times", SAID.slice(0, 2)],
    ["settle", SAID.slice(1)],
  ] as const) {
    await island(page, saying(MEETING, [...lines]));
    // With nothing said yet she is in the strip, and says there with whom she talks.
    await expect(page.locator(lines.length > 0 ? "#hud-state" : "#hud-live-what")).toHaveText(
      MEETING,
    );
    for (const { who, text } of lines) {
      await expect(page.locator("#hud-subtitles")).toContainText(who);
      await expect(page.locator("#hud-subtitles")).toContainText(text);
    }
    // Nothing to press while they talk.
    await expect(page.locator("#hud-yes")).toBeHidden();
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
    expect(await spills(page)).toEqual([]);
  }
});

test("names and times of any length stay in the island", async ({ page }, info) => {
  const who = "Maximiliane-Alexandra von Hohenstein-Wittgensteins Eris";
  const text = "Dann Mittwoch, der 30. Dezember, 19:30 Uhr, im Restaurant am Alten Markt in Köln";
  await island(page, {
    ...saying(`Stimmt sich mit ${who} ab`, [
      { who, text },
      { who: "Mein Eris", mine: true, text },
    ]),
    lang: "de",
  });
  await page.screenshot({ path: info.outputPath("long-lines.png") });
  expect(await spills(page)).toEqual([]);
});

test("says that it was made", async ({ page }, info) => {
  const line = "지민 님과 약속을 잡았어요. 수요일 저녁 7시, 성수예요.";
  await island(page, { ...base, ring: "done", line });
  await expect(page.locator("#hud-state")).toHaveText("완료");
  await expect(page.locator("#hud-line")).toHaveText(line);
  await page.screenshot({ path: info.outputPath("done.png") });
  expect(await spills(page)).toEqual([]);
});

// An app used together (ADR 0964): what it does and cannot do stand with the question, on both sides.
const facts = (...rows: [string, string][]) => rows.map(([label, value]) => ({ label, value }));
for (const { name, line, about, yes, no, lang } of [
  {
    name: "app-ask",
    line: "**다 만들었어요.** 민지 님에게 보낼까요?",
    about: facts(
      ["이 앱이 하는 일", "목록 저장, 함께 고치기"],
      ["못 하는 일", "파일 · 마이크 · 다른 사이트 접근"],
    ),
    yes: "허용",
    no: "허용 안 함",
    lang: "ko",
  },
  {
    name: "app-offer",
    line: "**장보기 목록** 앱을 하늘 님이 함께 쓰자고 해요.",
    about: facts(
      ["담긴 것", "우유, 달걀 한 판, 대파 …"],
      ["못 하는 일", "파일 · 마이크 · 다른 사이트 접근"],
    ),
    yes: "설치 없이 열기",
    no: "열지 않기",
    lang: "ko",
  },
  {
    name: "app-long",
    line: `Maximiliane-Alexandra möchte **${"Wocheneinkaufsliste ".repeat(3).trim()}** mit Ihnen zusammen nutzen.`,
    about: facts(
      ["Darin", `${"Bio-Vollkornbrot ".repeat(6)}…`],
      ["Was sie nicht kann", "Dateien · Mikrofon · andere Websites nutzen"],
    ),
    yes: "Ohne Installation öffnen",
    no: "Nicht öffnen",
    lang: "de",
  },
]) {
  test(`asks about an app with what it does and cannot do: ${name}`, async ({ page }, info) => {
    const answers = { id: "held:friend-app", yes, no };
    await island(page, { ...asks(line), facts: about, answers, lang });
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
    const rows = page.locator("#hud-facts li");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText(about[1]?.value ?? "");
    await expect(page.locator("#hud-yes")).toHaveText(yes);
    await expect(page.locator("#hud-no")).toBeInViewport({ ratio: 1 });
    expect(await spills(page)).toEqual([]);
  });
}

test("says that the app went, and how to stop it", async ({ page }, info) => {
  const line = "민지 님에게 보냈어요. 언제든 “공유 멈춰”라고 하면 닫혀요.";
  await island(page, { ...base, ring: "done", line });
  await expect(page.locator("#hud-line")).toHaveText(line);
  await page.screenshot({ path: info.outputPath("app-sent.png") });
  expect(await spills(page)).toEqual([]);
});

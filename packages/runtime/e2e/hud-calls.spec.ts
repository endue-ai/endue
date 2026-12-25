import { expect, type Page, test } from "@playwright/test";

// A telephone call Eris makes for the person (ADR 0966) on their island, as wide as the island opens:
// the question whether she may, whom she calls, what the two say in two lines at most, what there is
// to decide with the answers offered, and what came of it. Each fits, in Korean and in the longest
// words; its pictures are kept.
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
  choices: [] as string[],
  lang: "ko",
  side: { working: 0, waiting: 0, gold: "#e8c98a", deep: "#d4a85f" },
};
const TALKING = "소담과 통화 중 · 0:07";
const eris = (text: string) => ({ who: "Eris", hers: true as const, text });
const them = (text: string, who = "소담") => ({ who, text });
const talking = (state: string, lines: unknown[]) => ({
  ...base,
  ring: "speaking",
  state,
  subtitles: { app: "소담", lines },
});

async function island(page: Page, view: unknown) {
  await page.goto("/apps/endue.eris/ui/hud.html?lang=ko");
  await page.waitForFunction(() => Boolean(window.deskHud));
  await page.evaluate((v) => window.deskHud.show(v), view);
  await expect(page.locator("#hud")).toBeVisible();
  // Its words come up in turn (hud-turn.css): measured and kept once they all have.
  await page.waitForTimeout(700);
}

/** Every part of the open island is inside it, and none lies over the next. */
const spills = (page: Page) =>
  page.evaluate(() => {
    const hud = document.querySelector("#hud")?.getBoundingClientRect();
    const parts = [...document.querySelectorAll("#hud-body > *:not([hidden]), #hud-choices button")]
      .map((el) => ({ id: el.id || el.textContent, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.height > 0);
    return parts
      .filter(
        ({ box }) =>
          !hud || box.left < hud.left || box.right > hud.right + 1 || box.bottom > hud.bottom + 1,
      )
      .map(({ id }) => id);
  });

test("asks whether she may call, with the number and where it was found", async ({
  page,
}, info) => {
  await island(page, {
    ...base,
    ring: "asking",
    state: "답을 기다려요",
    line: "소담(을지로)에 전화할까요? AI 비서라고 먼저 밝힐게요.",
    facts: [{ label: "02-1234-5678", value: "소담 홈페이지" }],
    answers: { id: "held:call-may-1", yes: "허용", no: "허용 안 함" },
  });
  await expect(page.locator("#hud-yes")).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#hud-facts")).toContainText("02-1234-5678");
  await page.screenshot({ path: info.outputPath("consent.png") });
  expect(await spills(page)).toEqual([]);
});

test("says in the strip that she looks for the number, and that it rings", async ({
  page,
}, info) => {
  for (const [name, state] of [
    ["finding", "전화번호 찾는 중"],
    ["dialling", "소담에 거는 중"],
  ] as const) {
    await island(page, { ...base, ring: "working", state });
    await expect(page.locator("#hud-live-what")).toHaveText(state);
    await expect(page.locator("#hud-body")).toBeHidden();
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
  }
});

test("shows the newest two lines of the call, with who said them", async ({ page }, info) => {
  for (const [name, lines] of [
    ["answered", []],
    ["greeting", [eris("안녕하세요, 대신 전화드린 AI 비서 에리스예요.")]],
    [
      "offer",
      [eris("토요일 저녁 7시, 네 명, 룸 있을까요?"), them("7시는 룸이 다 찼어요. 7시 반은 돼요.")],
    ],
    [
      "confirmed",
      [
        eris("7시 반 룸으로 부탁드려요. 이름은 이하늘이에요."),
        them("네, 토요일 7시 반 룸, 네 분 예약됐습니다."),
      ],
    ],
  ] as const) {
    await island(page, talking(TALKING, [...lines]));
    await expect(page.locator("#hud-state")).toHaveText(TALKING);
    for (const { who, text } of lines) {
      await expect(page.locator("#hud-subtitles")).toContainText(who);
      await expect(page.locator("#hud-subtitles")).toContainText(text);
    }
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
    expect(await spills(page)).toEqual([]);
  }
});

test("asks what there is to decide, each answer a press, at rest and through a turn", async ({
  page,
}, info) => {
  const asking = {
    ...base,
    ring: "asking",
    state: TALKING,
    line: "7시 반 룸은 된대요. 어떻게 할까요?",
    choices: ["7시 반 룸", "7시 홀", "다른 날 묻기"],
  };
  for (const view of [asking, { ...asking, rest: true }]) {
    await island(page, view);
    await expect(page.locator("#hud-state")).toHaveText(TALKING);
    await expect(page.getByText(asking.line)).toBeVisible();
    for (const choice of asking.choices)
      await expect(page.getByRole("button", { name: choice })).toBeInViewport({ ratio: 1 });
    expect(await spills(page)).toEqual([]);
  }
  await island(page, asking);
  await page.screenshot({ path: info.outputPath("choices.png") });
});

test("says what came of it, with the call in words a press away", async ({ page }, info) => {
  await island(page, {
    ...base,
    ring: "done",
    line: "**토요일 저녁 7시 반, 룸으로 예약했어요.**",
    facts: [
      { label: "소담 · 을지로", value: "4명 · 이하늘" },
      { label: "통화 1분 4초", value: "글로 남긴 통화 보기", open: true },
    ],
  });
  await expect(page.locator("#hud-state")).toHaveText("완료");
  await expect(page.getByRole("button", { name: "글로 남긴 통화 보기" })).toBeInViewport({
    ratio: 1,
  });
  await page.screenshot({ path: info.outputPath("done.png") });
  expect(await spills(page)).toEqual([]);
});

test("names, lines and answers of any length stay in the island", async ({ page }, info) => {
  const who = "Restaurant Zum Goldenen Hirschen am Alten Markt";
  const line =
    "Am Samstag um halb acht wäre im Wintergarten noch ein Tisch für vier Personen frei, um sieben leider nicht mehr.";
  await island(page, {
    ...talking(`Im Gespräch mit ${who} · 12:07`, [eris(line), them(line, who)]),
    lang: "de",
  });
  await page.screenshot({ path: info.outputPath("long-lines.png") });
  expect(await spills(page)).toEqual([]);
  await island(page, {
    ...base,
    lang: "de",
    ring: "asking",
    state: `Im Gespräch mit ${who} · 12:07`,
    line: `${line} Was soll ich sagen?`,
    choices: Array(3).fill("Samstag, halb acht im Wintergarten, bitte"),
  });
  await page.screenshot({ path: info.outputPath("long-choices.png") });
  expect(await spills(page)).toEqual([]);
  const cut = await page.locator("#hud-line").evaluate((el) => el.scrollHeight > el.clientHeight);
  expect(cut).toBe(false);
});

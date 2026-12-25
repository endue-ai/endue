import { expect, type Page, test } from "@playwright/test";

// What her island asks before an agent's act on a web page (ADR 0974), at rest and in her turn: the
// act in words, whole however long the page's own names are, its two buttons in reach, and no number
// set apart but the one to say. Its pictures are kept.
test.use({ viewport: { width: 660, height: 420 }, deviceScaleFactor: 2, locale: "ko-KR" });

declare global {
  interface Window {
    deskHud: { show(view: unknown): void };
  }
}

const asking = {
  heard: "",
  line: "",
  follow: 0,
  choices: [] as string[],
  lang: "ko",
  ear: "hearing",
  ring: "asking",
  side: { working: 1, waiting: 1, gold: "#e8c98a", deep: "#d4a85f" },
  top: { strip: 32, keys: "⌥↩" },
};
const press = { id: "approval:a-1", yes: "허용", no: "허용 안 함" };
/** Where the question stands: at rest, and through her turn. */
const PLACES = [
  { name: "at rest", rest: true, line: "#hud-standing-line" },
  { name: "in her turn", rest: undefined, line: "#hud-line" },
] as const;

async function island(page: Page, view: typeof asking & { rest?: true; answers: object }) {
  await page.goto(`/apps/endue.eris/ui/hud.html?lang=${view.lang}`);
  await page.waitForFunction(() => Boolean(window.deskHud));
  await page.evaluate((v) => window.deskHud.show(v), view);
  await expect(page.locator("#hud-no")).toBeVisible();
  // Its words come up in turn (hud-turn.css): measured and kept once they all have.
  await page.waitForTimeout(700);
}

/** What of her question is cut, or lies outside the island, which is 400 points tall at most. */
const lost = (page: Page, line: string) =>
  page.evaluate(
    (ids) => {
      const hud = document.querySelector("#hud")?.getBoundingClientRect();
      return ids.filter((id) => {
        const el = document.querySelector(id);
        const box = el?.getBoundingClientRect();
        if (!hud || hud.height > 400 || !el || !box?.height) return true;
        const inside = box.left >= hud.left && box.right <= hud.right && box.bottom <= hud.bottom;
        return !inside || el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > box.width + 1;
      });
    },
    [line, "#hud-yes", "#hud-no"],
  );

for (const { name, rest, line: at } of PLACES) {
  const shot = name.replaceAll(" ", "-");

  test(`${name}: what is pressed and on which site, with no number set apart`, async ({
    page,
  }, info) => {
    const line =
      "웹 페이지 조작: 11st.co.kr에서 “24시간 특가” 링크 누르기. 진행할까요? 되돌릴 수 없는 일이에요.";
    await island(page, { ...asking, rest, line, answers: press });
    await page.screenshot({ path: info.outputPath(`${shot}.png`) });
    await expect(page.locator(at)).toHaveText(line);
    await expect(page.locator(`${at} .code`)).toHaveCount(0);
    expect(await lost(page, at)).toEqual([]);
  });

  test(`${name}: only the number to say of what may cost something`, async ({ page }, info) => {
    const line =
      "웹 페이지 조작: shop.example.com에서 “99,000원 결제” 버튼 누르기. 진행할까요? 확인 숫자: 37";
    await island(page, { ...asking, rest, line, answers: { ...press, code: 37 } });
    await page.screenshot({ path: info.outputPath(`${shot}-pay.png`) });
    await expect(page.locator(`${at} .code`)).toHaveText(["37"]);
    expect(await lost(page, at)).toEqual([]);
  });

  // The core's longest line (`page_words.rs`): a field, a text and a button of 60 characters each,
  // and a site of 40.
  const sixty = (word: string) => `“${`${word} `.repeat(30).slice(0, 60)}…”`;
  const site = "…bdomain.of-a-shop-with-a-long-name.example";
  for (const [lang, act, end] of [
    [
      "ko",
      `${site}에서 ${sixty("받는 분 주소")} 입력 칸에 ${sixty("서울특별시 종로구")} 입력, 이어서 ${sixty("주문하고 결제하기")} 버튼에서 Return 키 누르기`,
      "진행할까요? 확인 숫자: 37",
    ],
    [
      "de",
      `${sixty("Bestellung")} in ${sixty("Lieferadresse")} (Feld) eingeben, dann Return auf ${sixty("Zahlungspflichtig")} (Taste) drücken in ${site}`,
      "Soll ich weitermachen? Zahl zur Bestätigung: 37",
    ],
  ] as const)
    test(`${name}: the longest names and site are read to the end: ${lang}`, async ({
      page,
    }, info) => {
      const answers = { ...press, code: 37 };
      await island(page, { ...asking, rest, lang, line: `Codex: ${act}. ${end}`, answers });
      await page.screenshot({ path: info.outputPath(`${shot}-long-${lang}.png`) });
      await expect(page.locator(at)).toContainText("a-long-name.example");
      await expect(page.locator(`${at} .code`)).toHaveText(["37"]);
      expect(await lost(page, at)).toEqual([]);
    });
}

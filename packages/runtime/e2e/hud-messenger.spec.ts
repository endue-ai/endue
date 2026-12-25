import { expect, type Page, test } from "@playwright/test";

// A request from the person's messenger on her island (ADR 0960), as wide as the island opens: that
// it came and what it asks, what she does, that she asked back in the messenger, and what came of
// it. Each fits, in Korean and with the longest line a messenger brings; its pictures are kept.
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
const ASKED = "어제 받은 견적서 PDF 김민수 팀장님께 메일로 보내줘. 검토 부탁드린다고.";
const doing = (now: string) => ({
  ...base,
  ring: "working",
  rest: true,
  work: [{ what: ASKED, now }],
});

async function island(page: Page, view: unknown) {
  await page.goto("/apps/endue.eris/ui/hud.html?lang=ko");
  await page.waitForFunction(() => Boolean(window.deskHud));
  await page.evaluate((v) => window.deskHud.show(v), view);
  await expect(page.locator("#hud")).toBeVisible();
  // Its words come up in turn (hud-turn.css): kept once they all have.
  await page.waitForTimeout(700);
}

/** Every text of the open island is inside it. */
const spills = (page: Page) =>
  page.evaluate(() => {
    const hud = document.querySelector("#hud")?.getBoundingClientRect();
    const parts = [...document.querySelectorAll("#hud-body > *:not([hidden])")];
    return parts
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return (
          !hud || box.left < hud.left || box.right > hud.right + 1 || box.bottom > hud.bottom + 1
        );
      })
      .map((el) => el.id);
  });

for (const [name, view, state, line] of [
  [
    "arrived",
    { ring: "working", state: "메신저에서 온 부탁", line: ASKED },
    "메신저에서 온 부탁",
    ASKED,
  ],
  [
    "asked",
    { ring: "asking", state: "메신저로 물어봤어요", line: "보내기 전에 답을 기다려요." },
    "메신저로 물어봤어요",
    "보내기 전에 답을 기다려요.",
  ],
  [
    "done",
    { ring: "done", line: "김민수 팀장님께 보냈어요." },
    "완료",
    "김민수 팀장님께 보냈어요.",
  ],
  [
    "long",
    { ring: "working", state: "메신저에서 온 부탁", line: `${ASKED} `.repeat(6) },
    "메신저에서 온 부탁",
    ASKED,
  ],
] as const) {
  test(`opens down to say it: ${name}`, async ({ page }, info) => {
    await island(page, { ...base, ...view });
    await expect(page.locator("#hud-state")).toHaveText(state);
    await expect(page.locator("#hud-line")).toContainText(line);
    // It is answered in the messenger: nothing to press here, and no way to talk to her in it.
    await expect(page.locator("#hud-yes")).toBeHidden();
    await expect(page.locator("#hud-no")).toBeHidden();
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
    expect(await spills(page)).toEqual([]);
  });
}

test("stays in the strip while she works", async ({ page }, info) => {
  for (const [name, now] of [
    ["finding", "메일에서 찾는 중"],
    ["writing", "메일 쓰는 중"],
    ["sending", "보내는 중"],
  ] as const) {
    await island(page, doing(now));
    await expect(page.locator("#hud-live-what")).toHaveText(now);
    await expect(page.locator("#hud-line")).toBeHidden();
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
  }
});

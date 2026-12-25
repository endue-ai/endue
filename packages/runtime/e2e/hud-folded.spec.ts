import { expect, type Page, test } from "@playwright/test";

// Her island folded in the menu bar's strip by default (ADR 0968), Listening on or off: she herself
// and a small microphone. Her turn brings it down as one shape and it folds when the turn is over;
// the pointer brings it down without a field, and the Type button beside Listening's, or her
// shortcut, brings the field out. In every language of the desk, and its pictures are kept.
test.use({ viewport: { width: 660, height: 240 }, deviceScaleFactor: 2, locale: "ko-KR" });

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
  ear: "hearing",
  side: { working: 0, waiting: 0, gold: "#e8c98a", deep: "#d4a85f" },
  top: { strip: 32, keys: "⌥↩" },
};
const rest = { ...base, ring: "rest", rest: true, line: "Eris가 쉬고 있어요" };

const show = (page: Page, view: unknown) =>
  page.evaluate((v) => window.deskHud.show(v), view as never);
/** What the shell tells the island's page: the pointer is on it, the keys are its field's. */
const tell = (page: Page, now: { over?: boolean; type?: boolean }) =>
  page.evaluate(({ over, type }) => {
    const hud = window.deskHud as unknown as { over(on: boolean): void; type(on: boolean): void };
    if (over !== undefined) hud.over(over);
    if (type !== undefined) hud.type(type);
  }, now);
/** Its words come up in turn (hud.css): measured and kept once they all have. */
const settled = (page: Page) => page.waitForTimeout(700);

async function island(page: Page, view: unknown, lang = "ko") {
  await page.goto(`/apps/endue.eris/ui/hud.html?lang=${lang}`);
  await page.waitForFunction(() => Boolean(window.deskHud));
  await show(page, view);
  await expect(page.locator("#hud")).toBeVisible();
  await settled(page);
}

const size = async (page: Page) => {
  const box = await page.locator("#hud").boundingBox();
  return { width: Math.round(box?.width ?? 0), height: Math.round(box?.height ?? 0) };
};

test("with Listening on she rests folded in the strip, with a small microphone", async ({
  page,
}, info) => {
  await island(page, rest);
  await page.screenshot({ path: info.outputPath("rest.png") });
  expect(await size(page)).toEqual({ width: 300, height: 32 });
  await expect(page.locator("#hud-ear")).toBeVisible();
  await expect(page.locator("#hud-body")).toBeHidden();
  await expect(page.locator("#hud-field")).toBeHidden();
});

test("the pointer brings her down in one short row, without a field", async ({ page }, info) => {
  await island(page, rest);
  await tell(page, { over: true });
  await settled(page);
  await page.screenshot({ path: info.outputPath("pointer.png") });
  await expect(page.locator("#hud-field")).toBeHidden();
  await expect(page.locator("#hud-ear-line")).toHaveText("음성 듣기가 켜져 있고 잘 듣고 있어요");
  await expect(page.locator("#hud-write")).toHaveText("입력⌥↩");
  const down = await size(page);
  expect(down.width).toBe(540);
  expect(down.height).toBeLessThanOrEqual(84);
});

test("Type brings the field out, which takes the keys, and it goes with the island", async ({
  page,
}, info) => {
  await island(page, rest);
  await tell(page, { over: true });
  await page.locator("#hud-write").click();
  // What the shell does for `hud_type`: the island's window takes the keys, and its page hears it.
  await tell(page, { type: true });
  await expect(page.locator("#hud-field")).toBeFocused();
  await page.keyboard.insertText("내일 3시 회의 옮겨 줘");
  await settled(page);
  await page.screenshot({ path: info.outputPath("typing.png") });
  await expect(page.locator("#hud-field")).toHaveValue("내일 3시 회의 옮겨 줘");
  await page.mouse.move(330, 230);
  await tell(page, { over: false, type: false });
  await expect(page.locator("#hud-body")).toBeHidden();
  expect(await size(page)).toEqual({ width: 300, height: 32 });
  await tell(page, { over: true });
  await expect(page.locator("#hud-body")).toBeVisible();
  await expect(page.locator("#hud-field")).toBeHidden();
  // Her shortcut, with no pointer near: down with the field, at once.
  await tell(page, { over: false, type: true });
  await expect(page.locator("#hud-field")).toBeFocused();
  await expect(page.locator("#hud-field")).toHaveValue("내일 3시 회의 옮겨 줘");
});

test("her turn comes down once, keeps one width, and folds when it is over", async ({
  page,
}, info) => {
  const heard = "내일 3시 회의 4시로 옮겨 줘";
  await island(page, rest);
  const widths: number[] = [];
  for (const [name, view] of [
    ["listening", { ...base, ring: "listening", heard }],
    ["thinking", { ...base, ring: "thinking", heard }],
    ["done", { ...base, ring: "done", line: "내일 회의를 4시로 옮겼어요." }],
    ["follow", { ...base, ring: "listening", line: "내일 회의를 4시로 옮겼어요.", follow: 8000 }],
  ] as const) {
    await show(page, view);
    await settled(page);
    await page.screenshot({ path: info.outputPath(`${name}.png`) });
    widths.push((await size(page)).width);
  }
  expect(widths).toEqual([540, 540, 540, 540]);
  await show(page, rest);
  await settled(page);
  expect(await size(page)).toEqual({ width: 300, height: 32 });
});

test("the short row holds in every language, whether she hears, does not, or is off", async ({
  page,
}, info) => {
  for (const lang of ["en", "ko", "ja", "zh", "fr", "de"])
    for (const ear of ["hearing", "deaf", "off"]) {
      await island(page, { ...rest, lang, ear }, lang);
      await tell(page, { over: true });
      await settled(page);
      if (ear === "deaf") await page.screenshot({ path: info.outputPath(`deaf-${lang}.png`) });
      const spills = await page.evaluate(() => {
        const box = (id: string) => document.getElementById(id)?.getBoundingClientRect();
        const [hud, line, write, mic] = ["hud", "hud-ear-line", "hud-write", "hud-listen"].map(box);
        if (!hud || !line || !write || !mic) return ["missing"];
        return [
          ...(line.right > write.left ? ["line over write"] : []),
          ...(write.right > mic.left ? ["write over mic"] : []),
          ...(mic.right > hud.right || line.left < hud.left ? ["out at a side"] : []),
          ...(Math.max(line.bottom, mic.bottom) > hud.bottom ? ["out below"] : []),
        ];
      });
      expect(spills, `${lang} ${ear}`).toEqual([]);
    }
});

// The desk in each of its languages (ADR 0458): Settings, the window menu and the bars say all their
// words at 1280x800 and 1024x500, and a change of language changes the open desk at once.
import { expect, type Page, test } from "@playwright/test";
import { openShell, windowMenu } from "./shell-helpers";

const SIZES = [
  { width: 1280, height: 800 },
  { width: 1024, height: 500 },
];
const SECTIONS = [
  "account",
  "general",
  "voice",
  "appearance",
  "keyboard",
  "apps",
  "connections",
  "advanced",
];

/** The texts in `selector` that something hides a part of: a box that clips, an ellipsis, the page. */
function cut(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((within) => {
    const found = new Set<string>();
    for (const root of document.querySelectorAll(within)) {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        const text = node.textContent?.trim();
        const parent = node.parentElement;
        if (!text || !parent?.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
          continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const r = range.getBoundingClientRect();
        let hidden = r.left < -1 || r.right > innerWidth + 1;
        let scrolls = false;
        for (let el: Element | null = parent; el && el !== document.body; el = el.parentElement) {
          const box = el.getBoundingClientRect();
          if (box.width <= 2 || box.height <= 2) {
            hidden = false;
            break;
          }
          const style = getComputedStyle(el);
          if (style.overflowX !== "visible" && (r.left < box.left - 1 || r.right > box.right + 1))
            hidden = true;
          if (style.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1)
            hidden = true;
          // What a list scrolls to is not cut.
          if (/auto|scroll/.test(style.overflowY)) scrolls = true;
          if (!scrolls && style.overflowY !== "visible" && r.bottom > box.bottom + 2) hidden = true;
          if (style.position === "fixed") break;
        }
        if (hidden) found.add(`${parent.className || parent.tagName}: ${text}`);
      }
    }
    return [...found];
  }, selector);
}

const run = (page: Page, id: string, args?: unknown) =>
  page.evaluate(([id, args]) => window.__shell.desk.runtime.commands.run(id as string, args), [
    id,
    args,
  ] as const);
const surface = (page: Page) => page.locator('section.surface[data-surface="endue.astronomy"]');

for (const lang of ["ja", "zh", "fr", "de"])
  for (const size of SIZES)
    test(`the desk in ${lang} fits ${size.width}x${size.height}`, async ({ page }, info) => {
      await page.setViewportSize(size);
      await openShell(page, `?lang=${lang}&reduced=1&astronomy=1&endue=signed-in&account=1`);
      const look = async (name: string, selector: string) => {
        await page.screenshot({ path: info.outputPath(`${name}.png`) });
        expect(await cut(page, selector), name).toEqual([]);
      };
      await look("desk", ".float-bar, .talk-launch");
      await run(page, "desk.apps.open", { app: "endue.astronomy" });
      await surface(page).waitFor();
      const menu = await windowMenu(page, "endue.astronomy");
      await look("window-menu", ".desktops-menu");
      await page.keyboard.press("Escape");
      await menu.waitFor({ state: "hidden" });
      await run(page, "desk.settings.open");
      const sections = page.locator(".desk-settings").getByRole("navigation").getByRole("button");
      await expect(sections).toHaveCount(SECTIONS.length);
      for (const [i, section] of SECTIONS.entries()) {
        await sections.nth(i).click();
        await look(`settings-${section}`, ".desk-settings");
        // Each of its tabs too (ADR 0945): Eris's four, Input's two, Apps' two.
        const tabs = page.locator(".desk-settings").getByRole("tab");
        for (let t = 1; t < (await tabs.count()); t++) {
          await tabs.nth(t).click();
          await look(
            `settings-${section}-${await tabs.nth(t).getAttribute("data-tab")}`,
            ".desk-settings",
          );
        }
      }
    });

// Signed out, the head of Settings invites the person to sign in, a sentence and not a name; over it
// the search field says what it searches.
for (const lang of ["en", "ko", "ja", "zh", "fr", "de"])
  test(`signed out, the head of Settings in ${lang} is whole`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openShell(page, `?lang=${lang}&reduced=1&account=signedout`);
    // The sidebar scrolls here, and the app's scrollbar takes 12 of its width; a headless browser
    // draws none, so its padding stands in.
    await page.addStyleTag({ content: ".settings-sidebar { padding-right: 24px !important; }" });
    await run(page, "desk.settings.open");
    await expect(page.locator(".settings-identity-button")).not.toHaveAttribute(
      "data-account",
      "signed-in",
    );
    expect(await cut(page, ".desk-settings .settings-sidebar")).toEqual([]);
    const search = await page.locator(".settings-search").evaluate((el: HTMLInputElement) => {
      const { font, paddingLeft, paddingRight, borderLeftWidth } = getComputedStyle(el);
      const ruler = document.createElement("canvas").getContext("2d");
      if (!ruler) throw new Error("no canvas");
      ruler.font = font;
      return {
        words: ruler.measureText(el.placeholder).width,
        // Of the box: a text field's clientWidth is already without its padding here.
        room:
          el.getBoundingClientRect().width -
          Number.parseFloat(paddingLeft) -
          Number.parseFloat(paddingRight) -
          2 * Number.parseFloat(borderLeftWidth),
      };
    });
    expect(search.words).toBeGreaterThan(0);
    expect(search.words).toBeLessThanOrEqual(search.room);
  });

test("a language chosen in Settings changes the open desk at once, an app's window with it", async ({
  page,
}, info) => {
  await openShell(page, "?lang=en&reduced=1&astronomy=1");
  await run(page, "desk.apps.open", { app: "endue.astronomy" });
  const title = surface(page).locator(".surface-title");
  await expect(title).toHaveText("Solar system");
  const before = await surface(page).boundingBox();
  await run(page, "desk.settings.open");
  const settings = page.locator(".desk-settings");
  const choice = settings.locator('[data-key="setting-desk.language"]');
  await expect(choice.locator("option")).toHaveText([
    "Follow the system",
    "English",
    "한국어",
    "日本語",
    "简体中文",
    "Français",
    "Deutsch",
  ]);
  for (const [lang, general, window_, command] of [
    ["de", "Allgemein", "Sonnensystem", "Sonnensystem erkunden"],
    ["ja", "一般", "太陽系", "太陽系を探索"],
    ["fr", "Général", "Système solaire", "Explorer le système solaire"],
    ["zh", "通用", "太阳系", "探索太阳系"],
    ["ko", "일반", "태양계", "태양계 탐색하기"],
    ["en", "General", "Solar system", "Explore the solar system"],
  ] as const) {
    await choice.selectOption(lang);
    await expect(settings.getByRole("heading", { level: 1 })).toHaveText(general);
    await expect(title).toHaveText(window_);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            window.__shell.desk.runtime.commands.list().find((c) => c.id === "endue.astronomy.open")
              ?.title,
        ),
      )
      .toBe(command);
    expect(await surface(page).boundingBox()).toEqual(before);
    await page.screenshot({ path: info.outputPath(`${lang}.png`) });
  }
});

/** The shell's own words a part put in the page when it was made (issue 1680): labels, titles, text. */
const SHELL_WORDS = () =>
  Object.fromEntries(
    (
      [
        ["send", ".composer-send", "title"],
        ["grip", ".talk-grip", "title"],
        ["hint", ".composer-hint", null],
        ["chips", ".attach-chips", "aria-label"],
        ["running", ".running", "aria-label"],
        ["drop", ".drop-zone span", null],
        ["profiles", "nav.modes", "aria-label"],
        ["desktops", "nav.desktops", "aria-label"],
        ["bar", "aside.sidebar", "aria-label"],
        ["card", ".eris-said", "aria-label"],
        ["close", ".eris-said-close", "aria-label"],
      ] as const
    ).map(([name, selector, attribute]) => {
      const el = document.querySelector(selector);
      return [name, attribute ? el?.getAttribute(attribute) : el?.textContent?.trim()];
    }),
  );

test("the shell's own words follow a language chosen in Settings (issue 1680)", async ({
  page,
}) => {
  await openShell(page, "?lang=en&reduced=1");
  const english = {
    send: "Send",
    grip: "Drag to move · double-click to put back",
    hint: "Type to Eris, or press her to talk",
    chips: "Attached to your next line",
    running: "Happening now",
    drop: "Hand to Eris",
    profiles: "Profiles",
    desktops: "Desktop",
    bar: "Agents · Spaces",
    card: "What Eris said",
    close: "Close",
  };
  expect(await page.evaluate(SHELL_WORDS)).toEqual(english);
  await run(page, "desk.settings.open");
  const choice = page.locator('.desk-settings [data-key="setting-desk.language"]');
  await choice.selectOption("ko");
  await expect
    .poll(() => page.evaluate(SHELL_WORDS))
    .toEqual({
      send: "보내기",
      grip: "끌어서 옮기기 · 두 번 눌러 제자리로",
      hint: "Eris에게 글로 쓰거나, Eris를 눌러 말하세요",
      chips: "다음 말에 첨부됨",
      running: "지금 벌어지는 일",
      drop: "Eris에게 건네기",
      profiles: "프로필",
      desktops: "데스크톱",
      bar: "에이전트 · 스페이스",
      card: "Eris가 한 말",
      close: "닫기",
    });
  await choice.selectOption("en");
  await expect.poll(() => page.evaluate(SHELL_WORDS)).toEqual(english);
});

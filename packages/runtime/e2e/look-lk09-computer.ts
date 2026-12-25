// How Eris uses the computer, for LK-09's look spec (look-lk09.spec.ts): the Computer page with
// every section filled (ADR 0900), the shortcuts that stand in for settings, and the card of an act
// that costs (ADR 0896), each in English and in Korean, with names as long as a person's get.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { Look } from "./look-lk09-looks";

const apps = join(import.meta.dirname, "../../../apps");
const LANGUAGES = ["en", "ko"] as const;
/** The app's words in the languages these pages are drawn in. */
const catalogs = (app: string) =>
  Object.fromEntries(
    LANGUAGES.map((language) => [
      language,
      JSON.parse(readFileSync(join(apps, app, "messages", `${language}.json`), "utf8")),
    ]),
  );
/** Puts the desk's language and those words on the test host the setup made. */
const SPOKEN = `Object.assign(look, {
  language: data.language, messages: { folder: "messages", catalogs: data.catalogs } });`;

const bounds = { x: 0, y: 25, width: 900, height: 700 };
const window = (id: number, app: string, title?: string) => ({
  ...{ id, pid: 400 + id, app, title, bounds, layer: 0, onScreen: true },
});
const SHEET = "2026년 4분기 실적 정리와 다음 분기 예산 제안서 (최종) - 수정 3 - Google Docs";
const computer = {
  windows: [
    window(7, "Safari", SHEET),
    window(9, "TextEdit", "Untitled"),
    window(12, "TextEdit", "Untitled"),
    window(15, "카카오톡"),
  ],
  checks: [
    { check: "accessibility", ok: true, ms: 1 },
    { check: "screen-recording", ok: false, ms: 1 },
    { check: "displays", ok: true, ms: 2, count: 2 },
    { check: "pictures", ok: false, ms: 12, error: "a screenshot needs Screen Recording" },
    { check: "windows", ok: true, ms: 31, count: 14 },
    { check: "controls", ok: true, ms: 1240, count: 1180 },
    { check: "pointer", ok: false, ms: 1500 },
  ],
  times: [
    { method: "computer.input.click", count: 120, middle: 210, slow: 2480 },
    { method: "computer.ax.perform", count: 31, middle: 64, slow: 180 },
    { method: "computer.windows.act", count: 1, middle: 990, slow: 990 },
  ],
  apps: [
    ["카카오톡", 14, 10, 1, 4, 1, 3, 2],
    ["Microsoft Visual Studio Code - Insiders", 1, 0, 0, 0, 0, 0, 0],
  ].map(([app, sent, changed, same, keptBack, failed, asked, allowed]) => ({
    ...{ app, sent, changed, same, keptBack, failed, asked, allowed },
  })),
};

/** Shows the part at `selector`, once it is there. */
const show = (selector: string) => async (page: Page) => {
  await page.locator(selector).first().waitFor();
  await page.locator(selector).first().scrollIntoViewIfNeeded();
};

const computerPage = (language: string): Look => ({
  app: "computer",
  id: "endue.computer",
  setup: `const act = (summary) => ({ summary, events: 1, app: { pid: 407, name: "Safari" } });
    look = {
      settings: { apps: ["com.apple.Safari", "com.microsoft.VSCodeInsiders"] },
      handlers: {
        "computer.permissions.status": () => ({ accessibility: true, screenRecording: false,
          bundleId: "ai.endue.desktop", stopped: false, only: data.windows[0] }),
        "computer.windows": () => ({ windows: data.windows }),
        "computer.check": ({ timesOnly }) => ({ checks: timesOnly ? [] : data.checks,
          times: data.times, apps: data.apps }),
        "computer.input.type": ({ text }) => {
          document.getElementById("check-field").value = text;
          return act("type in endue");
        },
      } };
    ${SPOKEN}`,
  data: { ...computer, language, catalogs: catalogs("computer") },
  ready: "#only-lift:not([hidden])",
  pages: [
    [`one-window-${language}`, show("#only")],
    [
      `check-${language}`,
      async (page) => {
        await page.locator("#check").click();
        await show("#checks li:nth-child(8)")(page);
      },
    ],
    [`counts-${language}`, show("#tally li:last-child")],
  ],
});

const shortcutsPage = (language: string): Look => ({
  app: "shortcuts",
  id: "endue.shortcuts",
  setup: `Object.defineProperty(navigator, "platform", { value: "MacIntel" });
    look = { settings: { chosen: data.chosen },
      commands: { "desk.shortcuts.list": () => ({ shortcuts: data.shortcuts }) } };
    ${SPOKEN}`,
  data: {
    language,
    catalogs: catalogs("shortcuts"),
    shortcuts: [
      { id: "A", name: "야간 모드 켜고 화면 밝기 낮추고 방해금지까지 한 번에 켜기" },
      { id: "B", name: "Low Power Mode" },
      { id: "C", name: "Morning" },
    ],
    chosen: [
      { id: "A", name: "A", tier: "now", phrases: ["잘 준비"], control: "night-shift", does: "on" },
      { id: "B", name: "B", tier: "ask", phrases: [] },
    ],
  },
  ready: "#shortcuts li:nth-child(3)",
  pages: [[`stand-ins-${language}`]],
});

/** The card's text as the core words it: the button, its app and the question over it. */
const PRESS = { en: 'press "확인" (button) in Safari', ko: "Safari에서 “확인” 버튼 누르기" };
const ASKS = `“${SHEET}”의 유료 글꼴 3개를 9,900원에 결제할까요? 결제한 뒤에는 되돌릴 수 없습니다.`;

const approvalCard = (language: keyof typeof PRESS): Look => ({
  app: "permissions",
  id: "endue.permissions",
  setup: `look = { settings: { "approval-cards": true }, handlers: {
      "app.list": () => ({ apps: [] }), "perm.list": () => ({ grants: [] }),
      "events.subscribe": () => ({ subscriptionId: "sub-1" }), "perm.approve": () => ({}) } };
    ${SPOKEN}`,
  data: { language, catalogs: catalogs("permissions") },
  ready: "#scrim",
  pages: [
    [
      `costly-act-${language}`,
      async (page) => {
        const data = {
          approvalId: "a1",
          caller: "agent:eris",
          action: "computer.ax.perform",
          permission: { permission: "computer:control" },
          target: "Safari (com.apple.Safari)",
          preview: { kind: "input", text: `${PRESS[language]}\n“${ASKS}”` },
          risk: "pay",
          untilStopApp: "Safari",
        };
        await page.evaluate(
          (event) =>
            (globalThis as unknown as { __host: { emit(e: unknown): void } }).__host.emit(event),
          { event: "perm.approval", data },
        );
        await page.locator("#approval-risk .desk-callout").waitFor();
      },
    ],
  ],
  headerAt: null,
});

/** The pages, each in English and in Korean. */
export const COMPUTER: Look[] = LANGUAGES.flatMap((language) => [
  computerPage(language),
  shortcutsPage(language),
  approvalCard(language),
]);

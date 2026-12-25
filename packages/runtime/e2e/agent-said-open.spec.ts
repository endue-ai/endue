// An agent's answer bubble as the person reads it (ADR 0796): a new answer has a dot, on the bubble
// and on the agent's avatar in the bar; the line it shows is the one that says what the answer came
// to, not its lead-in; under the pointer it opens in place with the whole reply and Open, Reply and
// Copy; once left it folds to its chip; Reply sends the talk line to the agent following that
// answer; its close button puts it away.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import type { SurfacePlacement } from "../src/modes/types";
import { DESK, openShell, step } from "./shell-helpers";

test.use({ viewport: DESK });

/** Where the PR's frames go, when asked: `SAID_SHOTS=<dir>`, each in the dark scheme and the light. */
const SHOTS = process.env.SAID_SHOTS;

async function shot(page: Page, name: string, height = 360): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  for (const scheme of ["dark", "light"]) {
    await page.evaluate(
      (s) => window.__shell.desk.runtime.settings.set("desk.theme.scheme", s),
      scheme,
    );
    await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
    await step(page, 300);
    await page.screenshot({
      path: join(SHOTS, `${name}-${scheme}.png`),
      clip: { x: 0, y: 170, width: 820, height },
    });
  }
  await page.evaluate(() => window.__shell.desk.runtime.settings.set("desk.theme.scheme", "dark"));
}

const ANSWER = [
  "좋아요, 살펴볼게요.",
  "",
  "원인은 토큰을 새로 받을 때 만료 시각을 초 단위로 비교한 거예요. 서버는 밀리초로 주기 때문에 갱신 직후 토큰이 만료된 것으로 읽혀요.",
  "",
  "- `auth/session.ts` 48행: `expiresAt * 1000` 빠짐",
  "- 재현 테스트 1개 추가",
  "",
  "PR을 열까요?",
].join("\n");

async function seed(page: Page) {
  await openShell(page, "?lang=ko&local-agents=1");
  await page.evaluate(async () => {
    const win = (id: string, x: number, w: number): SurfacePlacement => ({
      id,
      app: "endue.shell",
      x,
      y: 50,
      w,
      h: 420,
      pinned: false,
    });
    await window.__shell.wm.desktop(1);
    await window.__shell.wm.session({
      1: {
        surfaces: [win("calendar", 150, 420), win("notes", 590, 640)],
        eris: null,
        rail: { visible: true },
        drawer: { visible: true },
      },
    });
    await window.__shell.wm.focus("notes");
  });
  await page.locator('.sidebar [data-local-agent="claude"]').click();
  await page.keyboard.press("Escape");
  await page.mouse.move(1000, 700);
  await page.evaluate(
    (text) =>
      window.__shell.desk.store.set({
        agentSends: [
          {
            view: "local:claude",
            line: "로그인이 가끔 풀리는 버그 원인 찾아줘",
            state: "done",
            at: 0,
            took: 42_300,
            said: "원인은 토큰을 새로 받을 때 만료 시각을 초 단위로 비교한 거예요. 서버는 밀리초로 주기 때문에 갱신 직후 토큰이 만료된 것으로 읽혀요.",
            text,
            sessionId: "s-7",
          } as never,
        ],
      }),
    ANSWER,
  );
}

const said = (page: Page) => page.locator(".agent-float-said");

test("a new answer is dotted, opens in place under the pointer, and folds once left", async ({
  page,
}) => {
  await seed(page);
  await expect(said(page)).toHaveAttribute("data-unread", "");
  await expect(page.locator('.sidebar [data-local-agent="claude"]')).toHaveClass(/has-unread/);
  await expect(said(page).locator(".agent-float-said-line")).toHaveText(/^원인은 토큰을/);
  await shot(page, "said-new");
  await said(page).locator(".agent-float-said-main").hover();
  await step(page, 200);
  await expect(said(page)).toHaveAttribute("data-peek", "");
  await expect(said(page).locator(".agent-float-said-full li")).toHaveCount(2);
  await expect(said(page).locator('[data-act="open"]')).toBeVisible();
  await expect(said(page).locator('[data-act="reply"]')).toBeVisible();
  await expect(said(page)).not.toHaveAttribute("data-unread", "");
  await expect(page.locator('.sidebar [data-local-agent="claude"]')).not.toHaveClass(/has-unread/);
  await shot(page, "said-open", 480);
  await page.mouse.move(1000, 700);
  await step(page, 400);
  await expect(said(page)).not.toHaveAttribute("data-peek", "");
  await expect(said(page), "whole a moment after it was left").toHaveAttribute("data-mode", "full");
  await step(page, 4_200);
  await expect(said(page)).toHaveAttribute("data-mode", "folded");
  await shot(page, "said-folded");
  // The folded chip opens in place again under the pointer.
  await said(page).hover();
  await step(page, 200);
  await expect(said(page)).toHaveAttribute("data-peek", "");
});

test("Reply sends the talk line to the agent, following that answer, and opens no window", async ({
  page,
}) => {
  await seed(page);
  await said(page).locator(".agent-float-said-main").hover();
  await step(page, 200);
  await said(page).locator('[data-act="reply"]').click();
  const reply = page.locator(".talk-reply");
  await expect(reply).toBeVisible();
  await expect(reply.locator(".talk-reply-text")).toHaveText(/^이 답에 이어서: 원인은 토큰을/);
  await expect(page.locator("#composer-input")).toBeFocused();
  await page.keyboard.type("PR 열어줘");
  expect(await page.evaluate(() => window.__shell.desk.store.get().talkReply?.sessionId)).toBe(
    "s-7",
  );
  expect(
    await page.evaluate(() =>
      Object.values(window.__shell.desk.store.get().wm.windows)
        .flat()
        .some((w) => w.id.startsWith("local:")),
    ),
  ).toBe(false);
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({
      path: join(SHOTS, "said-reply-dark.png"),
      clip: { x: 0, y: 170, width: 1100, height: 720 },
    });
  }
});

test("its close button puts it away until the next answer", async ({ page }) => {
  await seed(page);
  await said(page).locator(".agent-float-said-main").hover();
  await step(page, 200);
  await said(page).locator(".agent-float-said-close").click();
  await expect(said(page)).toBeHidden();
  await page.evaluate(() =>
    window.__shell.desk.store.set({
      agentSends: [
        { view: "local:claude", line: "또", state: "done", at: 9, said: "다 고쳤어요." } as never,
      ],
    }),
  );
  await expect(said(page)).toBeVisible();
  await expect(said(page).locator(".agent-float-said-line")).toHaveText("다 고쳤어요.");
});

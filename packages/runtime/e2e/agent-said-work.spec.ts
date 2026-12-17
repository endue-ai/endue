// The bubble while an endue agent works on a line the talk line sent it, and when it asks
// (ADR 0797): the line sent, how long it has worked, the tools it used and the line it writes, with
// Stop, which stays under the pointer as the bubble opens in place; what it asks comes with its
// card's answers and the waiting ring on its face, and a press on one answers it and shows the run
// the answer resumes, to its answer. No window opens.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import type { SurfacePlacement } from "../src/modes/types";
import { DESK, openShell, step } from "./shell-helpers";

test.use({ viewport: DESK });

const MISO = "ag_sample0000000000000000001";
/** Where the PR's frames go, when asked: `SAID_SHOTS=<dir>`, each in the dark scheme and the light. */
const SHOTS = process.env.SAID_SHOTS;

const said = (page: Page) => page.locator(".agent-float-said");

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  for (const scheme of ["dark", "light"]) {
    await page.evaluate(
      (s) => window.__shell.desk.runtime.settings.set("desk.theme.scheme", s),
      scheme,
    );
    await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
    await step(page, 300);
    const face = await page.locator(".agent-float").first().boundingBox();
    const box = await said(page).boundingBox();
    if (!face || !box) throw new Error("no bubble to show");
    const x = Math.max(0, Math.min(face.x, box.x) - 140);
    const y = Math.max(0, Math.min(face.y, box.y) - 60);
    await page.screenshot({
      path: join(SHOTS, `${name}-${scheme}.png`),
      clip: { x, y, width: 820, height: Math.max(face.height, box.height) + 140 },
    });
  }
  await page.evaluate(() => window.__shell.desk.runtime.settings.set("desk.theme.scheme", "dark"));
}

/** A desk with two windows, Miso's face on it, and a line sent to Miso whose run is held open. */
async function sendToMiso(page: Page) {
  await openShell(page, "?lang=ko&endue=signed-in");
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
  await page.locator(`.sidebar [data-endue-agent="${MISO}"]`).click();
  await page.mouse.move(1000, 700);
  await page.evaluate(() => window.__shell.bridge.fake.thread.hold());
  const field = page.locator("#composer-input");
  await expect(field).toBeFocused();
  await field.fill("로그인이 가끔 풀리는 버그 원인 찾아줘");
  await field.press("Enter");
  await step(page, 200);
}

test("while it works, the bubble shows the line, the time, the tools and what it writes", async ({
  page,
}) => {
  await sendToMiso(page);
  await expect(said(page)).toHaveAttribute("data-state", "working");
  await expect(said(page).locator(".agent-float-said-stop")).toHaveAttribute("title", "멈추기");
  await page.evaluate(() => {
    const run = window.__shell.bridge.fake.thread.held();
    run?.work({
      phase: "running",
      attempted: 9,
      succeeded: 9,
      failed: 0,
      groups: [
        { label: "파일 읽기", calls: 6, failed: 0 },
        { label: "검색", calls: 2, failed: 0 },
        { label: "명령", calls: 1, failed: 0 },
      ],
    });
    run?.delta("좋아요, 살펴볼게요.\n\n`auth/session.ts`에서 토큰을 갱신하는 부분을 보고 있어요");
  });
  await step(page, 18_000);
  const bubble = said(page);
  await expect(bubble.locator(".agent-float-said-sent")).toHaveText(
    "↳ 로그인이 가끔 풀리는 버그 원인 찾아줘",
  );
  await expect(bubble.locator(".agent-float-said-chip")).toHaveText("일하는 중");
  await expect(bubble.locator(".agent-float-said-meta")).toHaveText("18초");
  await expect(bubble.locator(".agent-float-said-tool")).toHaveText([
    "파일 읽기 6",
    "검색 2",
    "명령 1",
  ]);
  await expect(bubble.locator(".agent-float-said-line")).toHaveText(
    "auth/session.ts에서 토큰을 갱신하는 부분을 보고 있어요",
  );
  await expect(bubble).not.toHaveAttribute("data-unread", "");
  await expect(page.locator(`.sidebar [data-endue-agent="${MISO}"]`)).not.toHaveClass(/has-unread/);
  const width = await bubble.evaluate((el) => el.getBoundingClientRect().width);
  expect(width).toBeLessThanOrEqual(300.5);
  await shot(page, "said-working");
});

test("Stop stays under the pointer as the bubble opens in place, and ends the run", async ({
  page,
}) => {
  await sendToMiso(page);
  const runId = await page.evaluate(() => window.__shell.bridge.fake.thread.held()?.runId);
  const stop = said(page).locator(".agent-float-said-stop");
  const before = await stop.boundingBox();
  await stop.hover();
  await step(page, 200);
  await expect(said(page)).toHaveAttribute("data-peek", "");
  await expect(said(page).locator('[data-act="open"]')).toBeVisible();
  expect(await stop.boundingBox(), "nothing above it moves").toEqual(before);
  await stop.click();
  await step(page, 200);
  expect(await page.evaluate(() => window.__shell.bridge.fake.thread.stopped)).toEqual([runId]);
  await expect(said(page)).toBeHidden();
});

test("what it asks is answered on the bubble, and the run the answer resumes ends there", async ({
  page,
}) => {
  await sendToMiso(page);
  await page.evaluate(() => {
    const run = window.__shell.bridge.fake.thread.held();
    run?.needs("fix/session-expiry 브랜치로 PR을 열까요?", {
      correlationId: "call_ask_1",
      kind: "approval",
      text: "fix/session-expiry 브랜치로 PR을 열까요?",
      options: [
        { value: "approve", label: "PR 열어줘" },
        { value: "deny", label: "아직 두기" },
      ],
      multi: false,
      approve: "approve",
      safe: "deny",
      always: true,
    });
  });
  await step(page, 200);
  const bubble = said(page);
  await expect(bubble).toHaveAttribute("data-state", "asks");
  await expect(bubble.locator(".agent-float-said-line")).toHaveText(
    "fix/session-expiry 브랜치로 PR을 열까요?",
  );
  await expect(bubble.locator(".agent-float-said-choice")).toHaveText(["PR 열어줘", "아직 두기"]);
  await expect(page.locator(".agent-float").first(), "its face waits").toHaveAttribute(
    "data-presence",
    "waiting",
  );
  await shot(page, "said-asks");
  await bubble.locator(".agent-float-said-choice", { hasText: "PR 열어줘" }).click();
  await step(page, 200);
  const answers = await page.evaluate(() => window.__shell.bridge.fake.thread.answers);
  expect(answers).toEqual([
    expect.objectContaining({ agentId: MISO, correlationId: "call_ask_1", selected: "approve" }),
  ]);
  await expect(bubble).toHaveAttribute("data-state", "done");
  await expect(bubble.locator(".agent-float-said-line")).toHaveText("Here is what I found.");
  expect(
    await page.evaluate(() =>
      Object.values(window.__shell.desk.store.get().wm.windows)
        .flat()
        .some((w) => w.id.startsWith("endue-agent:")),
    ),
    "no window opened",
  ).toBe(false);
});

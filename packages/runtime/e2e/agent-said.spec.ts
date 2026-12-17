// What an agent answered, beside its face (ADR 0770, ADR 0793): a long answer wraps inside the
// bubble and stops at three lines, the whole of it in its title; a failure without a reason says
// that none came; at the desk's right edge the bubble stands left of the face. As on the Mac
// (12-17), where the answer ran on as one line across the desk.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import type { SurfacePlacement } from "../src/modes/types";
import { DESK, openShell, step } from "./shell-helpers";

test.use({ viewport: DESK });

/** Where the PR's frames go, when asked: `SAID_SHOTS=<dir>`, each in the dark scheme and the light. */
const SHOTS = process.env.SAID_SHOTS;

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  for (const scheme of ["dark", "light"]) {
    await page.evaluate(
      (s) => window.__shell.desk.runtime.settings.set("desk.theme.scheme", s),
      scheme,
    );
    await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
    await step(page, 400);
    await page.screenshot({
      path: join(SHOTS, `${name}-${scheme}.png`),
      clip: { x: 0, y: 40, width: 1100, height: 320 },
    });
  }
  await page.evaluate(() => window.__shell.desk.runtime.settings.set("desk.theme.scheme", "dark"));
}

/** An agent's window and Notes open on desktop 1, side by side, the agent's own under the bubble. */
async function seed(page: Page) {
  await page.evaluate(async () => {
    const win = (id: string, x: number, y: number, w: number): SurfacePlacement => ({
      id,
      app: "endue.shell",
      x,
      y,
      w,
      h: 300,
      pinned: false,
    });
    await window.__shell.wm.desktop(1);
    await window.__shell.wm.session({
      1: {
        surfaces: [win("calendar", 190, 60, 320), win("notes", 520, 60, 560)],
        eris: null,
        rail: { visible: true },
        drawer: { visible: true },
      },
    });
    await window.__shell.wm.focus("notes");
  });
  await step(page, 16);
}

const LONG =
  "저는 endue의 에이전트 「endue 해커」입니다. 화이트햇 보안 담당으로, endue.ai, endue.id, endue.space, endue.os를 대상으로 비파괴 방식의 보안 점검을 하고 발견한 취약점을 보고서로 정리합니다. 점검 범위와 일정은 미리 알려 드리고, 실제 서비스에는 영향을 주지 않습니다.";

const said = (page: Page) => page.locator(".agent-float-said");

/** Claude Code's last line, as the talk line keeps it. */
function answered(page: Page, send: Record<string, unknown>) {
  return page.evaluate(
    (more) =>
      window.__shell.desk.store.set({
        agentSends: [{ view: "local:claude", line: "넌 누구야?", at: 0, ...more } as never],
      }),
    send,
  );
}

test("a long answer wraps inside its bubble, three lines at most, the whole of it in its title", async ({
  page,
}) => {
  await openShell(page, "?lang=ko&local-agents=1");
  await seed(page);
  await page.locator('.sidebar [data-local-agent="claude"]').click();
  await page.keyboard.press("Escape");
  await page.mouse.move(720, 860);
  await answered(page, { state: "done", said: LONG, took: 7_400 });
  await expect(said(page)).toBeVisible();
  await expect(said(page).locator(".agent-float-said-chip")).toHaveText("답함");
  await expect(said(page).locator(".agent-float-said-meta")).toHaveText("방금 · 7.4초");
  await shot(page, "said-long");
  const { bubble, line, height, face } = await page.evaluate(() => {
    const b = document.querySelector<HTMLElement>(".agent-float-said");
    const l = b?.querySelector<HTMLElement>(".agent-float-said-line");
    const f = document.querySelector<HTMLElement>('.agent-float[data-view="local:claude"]');
    const box = (el: HTMLElement | null | undefined) => {
      const r = el?.getBoundingClientRect();
      return r && { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height };
    };
    const lh = l ? Number.parseFloat(getComputedStyle(l).lineHeight) : 0;
    return { bubble: box(b), line: box(l), height: lh, face: box(f) };
  });
  if (!bubble || !line || !face) throw new Error("no bubble");
  expect(bubble.w).toBeLessThanOrEqual(300.5);
  expect(line.r).toBeLessThanOrEqual(bubble.r);
  expect(line.l).toBeGreaterThanOrEqual(bubble.l);
  // Three lines, no more, and more than one: the answer wrapped.
  expect(line.h).toBeGreaterThan(height * 1.5);
  expect(line.h).toBeLessThanOrEqual(height * 3 + 1);
  expect(bubble.l).toBeGreaterThan(face.l + face.w / 2);
  await expect(said(page).locator(".agent-float-said-main")).toHaveAttribute("title", LONG);
  await expect(said(page)).toHaveAttribute("data-side", "right");
});

test("a failure with no reason says that none came", async ({ page }) => {
  await openShell(page, "?lang=ko&local-agents=1");
  await seed(page);
  await page.locator('.sidebar [data-local-agent="claude"]').click();
  await page.keyboard.press("Escape");
  await page.mouse.move(720, 860);
  await answered(page, { state: "failed", said: "", took: 800 });
  await expect(said(page)).toHaveAttribute("data-state", "failed");
  await shot(page, "said-no-reason");
  await expect(said(page).locator(".agent-float-said-main")).toHaveText(
    "실패방금 · 0.8초이유를 받지 못했어요. 눌러서 대화를 보세요.",
  );
});

test("at the desk's right edge the bubble stands left of the face", async ({ page }) => {
  await openShell(page, "?lang=ko&local-agents=1");
  await page.evaluate(() =>
    window.__shell.desk.store.set({ floats: [{ view: "local:claude", at: { x: 1300, y: 300 } }] }),
  );
  await answered(page, { state: "done", said: LONG, took: 7_400 });
  await expect(said(page)).toHaveAttribute("data-side", "left");
  const [bubble, face] = await Promise.all([
    said(page).boundingBox(),
    page.locator('.agent-float[data-view="local:claude"] .agent-float-face').boundingBox(),
  ]);
  if (!bubble || !face) throw new Error("no bubble");
  expect(bubble.x + bubble.width).toBeLessThanOrEqual(face.x);
  expect(bubble.x).toBeGreaterThanOrEqual(0);
});

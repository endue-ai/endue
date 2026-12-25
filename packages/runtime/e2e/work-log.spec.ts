// What Eris does in a folder, in her turn's card (ADR 0892): the steps as they come, a program with
// what it prints and Stop, the files that changed and the turn's Undo; in Korean on a narrow desk.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { openShell, step } from "./shell-helpers";

test.use({ viewport: { width: 1280, height: 860 } });

/** Where the PR's frames go, when asked: `WORK_SHOTS=<dir>`, each in the dark scheme and the light. */
const SHOTS = process.env.WORK_SHOTS;
async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  for (const scheme of ["light", "dark"]) {
    await page.evaluate(
      (s) => window.__shell.desk.runtime.settings.set("desk.theme.scheme", s),
      scheme,
    );
    await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
    await page.screenshot({ path: join(SHOTS, `${name}-${scheme}.png`) });
  }
}

/** Hold Eris's next turn, say `text` on the talk line, and let it fly into her. */
async function tell(page: Page, text: string): Promise<void> {
  await page.evaluate(() => window.__shell.bridge.fake.holdTurn());
  await page.locator("#composer-input").focus();
  await page.keyboard.type(text);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await step(page, 800);
  await step(page, 600);
}

interface Did {
  name: string;
  title: string;
  said?: string;
  ok?: boolean;
  /** The program the call starts, and what it prints. */
  runs?: string;
  prints?: string;
  code?: number;
  files?: object[];
}

/** Play `all` as her calls on the folder; one without `said` stays under way. */
async function play(page: Page, all: Did[]): Promise<void> {
  await page.evaluate((all) => {
    const turn = window.__shell.bridge.fake.turn();
    if (!turn) throw new Error("no turn held");
    const emit = (event: string, data: object) =>
      window.__shell.stub.emit({ event, data: { turnId: turn.id, ...data } } as never);
    all.forEach((did, at) => {
      const call = {
        callId: `c-${did.name}-${at}-${Math.random()}`,
        command: `desk.work.${did.name}`,
        provider: "desk.work",
        title: did.title,
      };
      turn.step({ kind: "tool", ...call });
      const runId = `r${at}`;
      if (did.runs)
        emit("work.run", {
          runId,
          kind: "started",
          run: {
            runId,
            command: did.runs,
            folder: "~/code/desk",
            startedAt: "2026-12-22T00:00:00Z",
          },
        });
      if (did.prints) emit("work.run", { runId, kind: "output", text: did.prints });
      if (did.code !== undefined) emit("work.run", { runId, kind: "ended", code: did.code });
      if (did.files) emit("work.files", { files: did.files });
      if (did.said === undefined) return;
      const ok = did.ok ?? true;
      turn.step({
        kind: "tool-result",
        ...call,
        ok,
        ...(ok ? { gist: did.said } : { message: did.said }),
      });
    });
  }, all);
  await step(page, 1200);
}

const LOOKED: Did[] = [
  { name: "find", title: "Work folder: Find files", said: "**/*.test.ts · 42" },
  { name: "search", title: "Work folder: Search the files", said: "“parseDate” · 7" },
  { name: "read", title: "Work folder: Read a file", said: "src/time/parse.ts · 1–120" },
  { name: "read", title: "Work folder: Read a file", said: "src/time/parse.test.ts · 1–88" },
];
const CHANGED: Did[] = [
  {
    name: "edit",
    title: "Work folder: Change a file",
    said: "src/time/parse.ts +6 −2",
    files: [{ path: "src/time/parse.ts", change: "changed", added: 6, removed: 2 }],
  },
  {
    name: "run",
    title: "Work folder: Run a command",
    runs: "npm test -- parse",
    prints:
      "> desk@1.0.0 test\n> vitest run parse\n\n ✗ parses 31 February\n 1 failed, 11 passed\n",
    code: 1,
    said: "npm test -- parse ✗ 1",
  },
];
const RUNNING: Did = {
  name: "run",
  title: "Work folder: Run a command",
  runs: "npm test",
  prints:
    "> desk@1.0.0 test\n> vitest run\n\n ✓ src/time/parse.test.ts (12)\n ✓ src/time/zone.test.ts (30)\n",
};

test("her steps come one by one, and a program stops on a press", async ({ page }) => {
  await openShell(page, "?lang=en&work=folder");
  await tell(page, "Dates in February are wrong. Fix it and run the tests");
  const card = page.locator(".turn-card");
  const log = card.locator(".work-log");
  await play(page, LOOKED);
  await expect(log.locator(".turn-row-main")).toContainText("Work folderdesk");
  await expect(log.locator(".work-step")).toHaveCount(4);
  await play(page, [...CHANGED, RUNNING]);
  await expect(log.getByRole("button", { name: "2 earlier steps" })).toBeVisible();
  await expect(log.locator(".work-step")).toHaveCount(5);
  const last = log.locator(".work-step").last();
  await expect(last.locator(".work-out")).toContainText("src/time/zone.test.ts (30)");
  await expect(last.locator(".work-out")).not.toContainText("desk@1.0.0");
  // What failed keeps its last lines and its exit code.
  await expect(log.locator('.work-step[data-state="failed"]')).toContainText("Exit code 1");
  await expect(card.locator(".turn-stop")).toBeInViewport();
  await shot(page, "log-working");
  await last.getByRole("button", { name: "Stop npm test" }).click();
  expect(await page.evaluate(() => window.__shell.stub.calls.map((c) => c.method))).toContain(
    "work.stop",
  );
});

test("once done the steps fold, and the files that changed go back with one Undo", async ({
  page,
}) => {
  await openShell(page, "?lang=en&work=folder");
  await tell(page, "Dates in February are wrong. Fix it and run the tests");
  await play(page, [
    ...LOOKED,
    ...CHANGED,
    {
      name: "write",
      title: "Work folder: Write a file",
      said: "src/time/days.ts +24",
      files: [{ path: "src/time/days.ts", change: "added", added: 24 }],
    },
    { ...RUNNING, code: 0, said: "npm test ✓" },
  ]);
  await page.evaluate(() => {
    const turn = window.__shell.bridge.fake.turn();
    turn?.answer("February now ends on the 28th or 29th, and all 42 tests pass.");
    turn?.end();
  });
  await step(page, 1600);
  await step(page, 1600);
  const card = page.locator(".turn-card");
  const log = card.locator(".work-log");
  await expect(log.locator(".work-step")).toHaveCount(0);
  await expect(log.locator(".turn-row-main")).toContainText("8 steps");
  await expect(log.locator(".work-file")).toHaveCount(2);
  await shot(page, "log-done");
  await log.locator(".turn-row-main").click();
  await expect(log.locator(".work-step")).toHaveCount(8);
  await log.locator("button.work-step-line").last().click();
  await expect(log.locator(".work-out").last()).toContainText("vitest run");
  await shot(page, "log-opened");
  await log.locator(".turn-row-main").click();
  await expect(log.locator(".work-step")).toHaveCount(0);

  await page.evaluate(() => {
    const { commands } = window.__shell.desk.runtime;
    const run = commands.run.bind(commands);
    commands.run = ((id: string, args?: unknown) =>
      id === "desk.eris.undo"
        ? Promise.resolve({ said: "I undid it.", done: true, args })
        : run(id, args)) as typeof commands.run;
  });
  await log.getByRole("button", { name: "Undo changes" }).click();
  await expect(log.getByRole("button", { name: "Redo changes" })).toBeVisible();
  await expect(log.locator(".work-fold")).toContainText("undone");
  await shot(page, "log-undone");
});

test("in Korean on a small desk nothing runs out of her card", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openShell(page, "?lang=ko&work=folder");
  await tell(page, "2월 날짜가 틀려. 고치고 테스트해 줘");
  const long = `src/${"아주-긴-폴더-이름/".repeat(8)}날짜.ts`;
  await play(page, [
    { name: "read", title: "작업 폴더: 파일 읽기", said: `${long} · 1–120` },
    {
      name: "read",
      title: "작업 폴더: 파일 읽기",
      said: `${long.repeat(3)} 파일이 없습니다`,
      ok: false,
    },
    {
      name: "edit",
      title: "작업 폴더: 파일 고치기",
      said: `${long} +6 −2`,
      files: [
        { path: long, change: "changed", added: 6, removed: 2 },
        { path: "문서/설명.md", change: "moved", to: long },
      ],
    },
    {
      ...RUNNING,
      title: "작업 폴더: 명령 실행",
      runs: `npm test -- ${"--reporter=아주긴이름 ".repeat(12)}`,
      prints: `${"x".repeat(600)}\n끝\n`,
    },
  ]);
  const log = page.locator(".work-log");
  await log.locator(".work-fold").click();
  await expect(log.locator(".work-file")).toHaveCount(2);
  const [frame, wide] = await page.locator(".turn-body").evaluate((el) => {
    const box = el.getBoundingClientRect();
    const parts = [...el.querySelectorAll(".work-log *")].map((part) => {
      const at = part.getBoundingClientRect();
      return at.width === 0 ? 0 : at.right;
    });
    return [box.right, Math.max(...parts)];
  });
  // What is cut may be wider inside; what draws is not: no part that shows ends past the card.
  const over = await log.evaluate((el, right) => {
    const parts = el.querySelectorAll(
      ".work-step-line, .work-out, .work-file, .btn, .work-step-note",
    );
    return [...parts].filter((part) => part.getBoundingClientRect().right > right + 0.5).length;
  }, frame ?? 0);
  expect([over, (wide ?? 0) > 0]).toEqual([0, true]);
  await expect(page.locator(".turn-stop")).toBeInViewport();
  await shot(page, "log-small");
});

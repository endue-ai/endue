// Her question before a command line that matters (ADR 0892): why it waits, over the talk line; the
// number for what nothing takes back; and all of a command too long to say, also on a small desk in
// Korean.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { openShell } from "./shell-helpers";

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

/** The core holds a command line of hers: `work` is why it waits. */
async function hold(page: Page, text: string, work: object, task = true): Promise<void> {
  // The person is at the desk: a key was pressed (ADR 0500).
  await page.keyboard.press("Shift");
  await page.evaluate(
    ([text, work, task]) =>
      window.__shell.stub.emit({
        event: "perm.approval",
        data: {
          approvalId: "a-1",
          caller: "agent:eris",
          action: "proc.spawn",
          permission: { permission: "fs:work", folders: ["~/code/desk"], access: "edit" },
          target: "npm",
          preview: { kind: "command", text },
          ...(task ? { task: "turn-1" } : {}),
          work: { turnId: "turn-1", folder: "~/code/desk", ...work },
        },
      } as never),
    [text, work, task] as const,
  );
  await expect(page.locator(".talk-ask")).toBeVisible();
}

const answered = (page: Page) =>
  page.evaluate(() =>
    window.__shell.stub.calls
      .filter((c) => c.method === "perm.approve")
      .map((c) => (c.params as { answer: string }).answer),
  );

async function say(page: Page, line: string): Promise<void> {
  await page.locator("#composer-input").focus();
  await page.keyboard.type(line);
  await page.keyboard.press("Enter");
}

test("she says where a command reaches, and a yes for the conversation goes back", async ({
  page,
}) => {
  await openShell(page, "?lang=en&work=folder");
  await hold(page, "npm install", {
    waits: ["outside"],
    hosts: ["registry.npmjs.org"],
    why: "The tests need the packages.",
  });
  const ask = page.locator(".talk-ask");
  await expect(ask.locator(".talk-ask-line")).toHaveText(
    "May I run “npm install” in desk? It connects to registry.npmjs.org. Why: The tests need the packages.",
  );
  await expect(ask.locator(".talk-ask-whole")).toBeHidden();
  await shot(page, "ask-host");
  await say(page, "for this conversation");
  await expect.poll(() => answered(page)).toEqual(["task"]);
});

test("what nothing takes back takes the number, and a yes does not run it", async ({ page }) => {
  await openShell(page, "?lang=en&work=folder");
  const work = { waits: ["sends", "unconfined"], why: "The fix is ready to share." };
  await hold(page, "git push origin main", work, false);
  const line = page.locator(".talk-ask-line");
  await expect(line).toContainText("It sends or publishes something.");
  const code = /Number: (\d\d)/.exec((await line.textContent()) ?? "")?.[1] ?? "";
  expect(code).not.toBe("");
  await shot(page, "ask-number");
  await say(page, "yes");
  await expect(page.locator(".talk-ask")).toBeVisible();
  expect(await answered(page)).toEqual([]);
  await say(page, code);
  await expect.poll(() => answered(page)).toEqual(["once"]);
});

test("a long command is there whole, in Korean on a small desk", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await openShell(page, "?lang=ko&work=folder");
  const files = Array.from({ length: 24 }, (_, i) => `문서/아주-긴-이름의-파일-${i + 1}.md`);
  const command = `node 도구/옮기기.mjs \\\n  ${files.join(" \\\n  ")}`;
  await hold(page, command, {
    waits: ["outside"],
    write: [`~/Documents/${"긴-폴더-이름/".repeat(12)}`],
    why: "문서를 새 폴더로 옮기려고 해요.",
  });
  const whole = page.locator(".talk-ask-whole");
  await expect(whole).toHaveText(command);
  await expect(whole).toBeInViewport({ ratio: 1 });
  const ask = page.locator(".talk-ask");
  await expect(ask).toBeInViewport({ ratio: 1 });
  await expect(ask.locator(".talk-ask-line")).not.toContainText("전체는 데스크 화면에");
  // It wraps in the card and scrolls: nothing of it is cut at the side.
  const [wide, tall] = await whole.evaluate((el) => [
    el.scrollWidth <= el.clientWidth,
    el.scrollHeight > el.clientHeight,
  ]);
  expect([wide, tall]).toEqual([true, true]);
  await shot(page, "ask-whole");
  await say(page, "아니");
  await expect.poll(() => answered(page)).toEqual(["deny"]);
  await expect(ask).toBeHidden();
});

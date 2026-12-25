// An app Eris made used together with a friend (ADR 0964), on the shell page with ?together=1
// (fixture/together.ts), the spec playing the friend: she asks with what the app does and cannot do,
// the friend opens it, what they change is lit in the list with their name while the person goes on
// typing, what the person changes goes over, and stop ends it. Then the other side: a friend's list
// is asked about and opens without an install. Pictures of each go to the results.
import type { FriendMessage } from "@endue-ai/bridge";
import { expect, type Page, test } from "@playwright/test";
import { openApps, openShell } from "./shell-helpers";

test.use({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, locale: "ko-KR" });

const LIST = "local.list";
const windowOf = (page: Page, app: string) =>
  page.locator(`section.surface[data-surface^="${app}"]`);
const pageOf = (page: Page, app: string) =>
  page.frameLocator(`section.surface[data-surface^="${app}"] iframe`);
const rows = (page: Page, app = LIST) => pageOf(page, app).locator("#items li");
const step = (page: Page, ms: number) => page.evaluate((ms) => window.__shell.step(ms), ms);
const sent = (page: Page) => page.evaluate(() => window.__shell.together?.sent ?? []);
const says = (page: Page, message: object) =>
  page.evaluate((m) => window.__shell.together?.says(m as never), message);
const answers = (page: Page, task: string, message?: object) =>
  page.evaluate(([task, m]) => window.__shell.together?.answers(task, m as never), [
    task,
    message,
  ] as const);
const run = (page: Page, id: string, args: object = {}) =>
  page.evaluate(
    ([id, args]) => void window.__shell.desk.runtime.commands.run(id, args).catch(() => {}),
    [id, args] as const,
  );
const kinds = async (page: Page) => (await sent(page)).map(({ message }) => message?.kind);
const lastOf = async <K extends FriendMessage["kind"]>(page: Page, kind: K) => {
  await expect.poll(() => kinds(page)).toContain(kind);
  const all = await sent(page);
  const found = all.findLast(({ message }) => message?.kind === kind);
  return found as { task: string; message: Extract<FriendMessage, { kind: K }> };
};
const row = (text: string, done = false) => ({ text, done });
const ITEMS = [row("우유"), row("달걀 한 판"), row("대파"), row("두부 두 모")];

/** The person answers her question, as they say it. */
async function say(page: Page, line: string): Promise<void> {
  await page.locator("#composer-input").fill(line);
  await page.locator("#composer-input").press("Enter");
}

test("a list goes to a friend, and what each changes shows on both", async ({ page }, info) => {
  await openShell(page, "?together=1&lang=ko");
  await page.keyboard.press("Shift");
  await openApps(page, LIST);
  await expect(rows(page)).toHaveCount(4);
  await run(page, "desk.eris.app.share", { app: LIST, friend: "민지", keeps: "목록" });
  await step(page, 600);
  // What the app does and cannot do stands with the question, before anything goes.
  const about = page.locator(".talk-ask-facts > div");
  await expect(about).toHaveText([/^이 앱이 하는 일목록 저장, 함께 고치기$/, /^못 하는 일파일/]);
  expect(await sent(page)).toEqual([]);
  // What she says about it stands over the question, not on it.
  const [said, card] = [page.locator(".eris-said"), page.locator(".talk-ask")];
  const [over, under] = [await said.boundingBox(), await card.boundingBox()];
  expect((over?.y ?? 0) + (over?.height ?? 0)).toBeLessThan(under?.y ?? 0);
  await page.screenshot({ path: info.outputPath("ask.png") });
  await say(page, "보내");
  await step(page, 200);
  const { task, message } = await lastOf(page, "app.open");
  expect(message).toMatchObject({ name: "장보기 목록", data: { items: ITEMS } });
  await answers(page, task);
  await step(page, 1000);
  await page.screenshot({ path: info.outputPath("sent.png") });
  const { share } = message;
  await answers(page, task, { kind: "app.said", share, yes: true });
  const line = pageOf(page, LIST).locator(".desk-together");
  await expect(line).toHaveText("하늘 · 민지 함께 쓰는 중");

  // The person is typing the next thing while the friend ticks one and adds one.
  const field = pageOf(page, LIST).locator("#new");
  await field.fill("식빵");
  const theirs = [row("우유", true), ...ITEMS.slice(1), row("귤 한 봉지")];
  await says(page, { kind: "app.change", share, n: 1, on: 0, data: { items: theirs } });
  await expect(rows(page)).toHaveCount(5);
  await expect(rows(page).nth(4).locator(".desk-by")).toHaveText("민지");
  await expect(rows(page).nth(0).locator(".desk-by")).toHaveText("민지");
  await expect(rows(page).nth(0)).toHaveClass(/desk-lit/);
  await expect(rows(page).nth(1).locator(".desk-by")).toHaveCount(0);
  await windowOf(page, LIST).screenshot({ path: info.outputPath("lit.png") });
  await expect(rows(page).nth(0)).not.toHaveClass(/desk-lit/);
  await expect(field).toHaveValue("식빵");
  await expect(field).toBeFocused();

  // What the person does goes over whole, and their own row has no name.
  await field.press("Enter");
  await rows(page).nth(1).locator("label").click();
  await expect(rows(page).nth(1)).toHaveClass(/desk-lit/);
  await windowOf(page, LIST).screenshot({ path: info.outputPath("mine.png") });
  await step(page, 1200);
  const change = await lastOf(page, "app.change");
  expect(change.message).toMatchObject({
    share,
    on: 1,
    data: { items: [theirs[0], row("달걀 한 판", true), ...theirs.slice(2), row("식빵")] },
  });
  await windowOf(page, LIST).screenshot({ path: info.outputPath("both.png") });

  await run(page, "desk.eris.app.unshare");
  await expect(line).toHaveText("");
  await expect(line).toBeHidden();
  expect((await lastOf(page, "app.stop")).message.share).toBe(share);
  await expect(rows(page)).toHaveCount(6);
});

test("a friend's list opens after a yes, and closes when they stop", async ({ page }, info) => {
  await openShell(page, "?together=1&lang=ko");
  await page.keyboard.press("Shift");
  const share = "7d0c1d2e-0000-4000-8000-000000000001";
  const files = [{ path: "index.html", text: "<p>served by the fixture</p>" }];
  const size = { width: 470, height: 440, icon: "tasks" };
  const open = {
    kind: "app.open",
    share,
    name: "주말 장보기",
    ...size,
    files,
    data: { items: ITEMS },
  };
  await says(page, open);
  await step(page, 600);
  await expect(page.locator("#desk")).toContainText("민지 님이 함께 쓰자고 해요");
  await page.screenshot({ path: info.outputPath("offer.png") });
  expect(await windowOf(page, "local.shared-").count()).toBe(0);
  await say(page, "열어 줘");
  await expect(windowOf(page, "local.shared-")).toBeVisible();
  await expect(rows(page, "local.shared-")).toHaveCount(4);
  const line = pageOf(page, "local.shared-").locator(".desk-together");
  await expect(line).toHaveText("민지 · 하늘 함께 쓰는 중");
  expect((await lastOf(page, "app.said")).message).toMatchObject({ share, yes: true });
  await says(page, { kind: "app.change", share, n: 1, on: 0, data: { items: ITEMS.slice(1) } });
  await expect(rows(page, "local.shared-")).toHaveCount(3);
  await page.screenshot({ path: info.outputPath("opened.png") });
  await says(page, { kind: "app.stop", share });
  await expect(windowOf(page, "local.shared-")).toHaveCount(0);
});

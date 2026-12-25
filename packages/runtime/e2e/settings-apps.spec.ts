import { expect, type Locator, type Page, test } from "@playwright/test";
import { contrast, parseColor } from "../src/shell/contrast";
import { openShell } from "./shell-helpers";

// Settings › Apps, the one screen that manages apps (ADR 0930), on the shell page with apps from
// every origin (fixture/installed.ts), in Korean, the runtime's default: ⇧⌘X opens it (its own
// "Manage apps" in the keyboard list), each row says where its app came from with its switch, and a
// name opens the detail, where the market's own review updates and goes back, and a made app is
// removed after its question. Update all updates what asks nothing new and reviews the rest with
// the market's notes (ADR 0933). At 360px wide, in light and dark, nothing runs past the panel, the
// review included, and the question's red Remove reads at 4.5:1.

const dialog = (page: Page) => page.locator(".desk-settings");
const row = (page: Page, id: string) => dialog(page).locator(`[data-app-row="${id}"]`);
const line = (page: Page, id: string) => row(page, id).locator(".settings-row-label > p").first();
const detail = (page: Page) => dialog(page).locator(".market-detail");
/** A button's text over its own background, in the kit the shell page loads. */
const reads = (button: Locator) =>
  button.evaluate((el) => {
    const style = getComputedStyle(el);
    return { color: style.color, background: style.backgroundColor };
  });
const ratio = ({ color, background }: { color: string; background: string }) =>
  contrast(parseColor(color), parseColor(background));
const calls = (page: Page, method: string) =>
  page.evaluate(
    (m) =>
      window.__shell.stub.log.filter((e) => e.request.method === m).map((e) => e.request.params),
    method,
  );

async function openApps(page: Page, load = true): Promise<void> {
  if (load) await openShell(page, "?installed=1");
  await page.keyboard.press("Meta+Shift+X");
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).locator('[data-group="installed"] h3')).toHaveText("설치된 앱");
}

test("⇧⌘X opens Settings › Apps, each app saying where it came from", async ({ page }) => {
  await openApps(page);
  await expect(dialog(page).locator("#desk-settings-title")).toHaveText("앱");
  await expect(line(page, "market.clock")).toHaveText("마켓 앱 · 1.0.0 · 1.1.0 업데이트 있음");
  await expect(line(page, "endue.notes")).toHaveText(/^공식 앱 · /);
  await expect(line(page, "local.timer")).toHaveText("Eris가 만든 앱 · 0.1.0");
  await expect(line(page, "example.hello-ui")).toHaveText(
    "폴더에서 실행 · 0.1.0 · 이번 시작에만 꺼짐: 안전 모드",
  );
  await expect(line(page, "desk.palette")).toHaveText(/^endue 기본 앱 · /);
  // Below the apps, what they offer stays: no row leads to another window.
  await expect(dialog(page).locator('[data-key="settings-open-apps"]')).toHaveCount(0);
});

test("the keyboard list names ⇧⌘X as Manage apps, apart from ⌘, for Settings", async ({ page }) => {
  await openApps(page);
  await page.evaluate(() => window.__shell.desk.runtime.commands.run("desk.settings.keyboard"));
  const keys = (command: string) => dialog(page).locator(`[data-command="${command}"]`);
  await expect(keys("desk.settings.apps")).toContainText("앱 관리");
  await expect(keys("desk.settings.apps").locator("kbd")).toHaveText("⇧⌘X");
  await expect(keys("desk.settings.open").locator("kbd")).toHaveText("⌘,");
});

test("a row's switch turns its app off, and the row says so", async ({ page }) => {
  await openApps(page);
  const turn = row(page, "local.timer").getByRole("switch", {
    name: "Focus timer 켜기 또는 끄기",
    exact: true,
  });
  await expect(turn).toBeChecked();
  await turn.click();
  await expect(turn).not.toBeChecked();
  await expect(line(page, "local.timer")).toHaveText("Eris가 만든 앱 · 0.1.0 · 꺼짐");
  expect(await calls(page, "app.setEnabled")).toContainEqual(
    expect.objectContaining({ app: "local.timer", enabled: false }),
  );
});

test("the detail updates and goes back through the market's review, and pins", async ({ page }) => {
  await openApps(page);
  await row(page, "market.clock").getByRole("button", { name: "Clock" }).click();
  await expect(detail(page)).toContainText("마켓 앱 · apps.market.test에서 설치");
  await expect(detail(page)).toContainText("2027년 1월 2일에 직접 설치한 버전입니다.");
  await expect(detail(page)).toContainText("허용된 권한");
  await expect(page.locator(":focus")).toHaveAttribute("data-key", "apps-back");

  await detail(page).getByRole("button", { name: "업데이트", exact: true }).click();
  const asked = detail(page).getByRole("alertdialog");
  await expect(asked).toBeVisible();
  expect(await calls(page, "app.install")).toEqual([]);
  await asked.getByRole("button", { name: "설치" }).click();
  await expect(detail(page)).toContainText("버전 1.1.0");
  expect(await calls(page, "app.install")).toEqual([
    expect.objectContaining({ id: "market.clock", sha256: "c".repeat(64) }),
  ]);

  await detail(page).getByRole("button", { name: "1.0.0 버전으로 되돌리기" }).click();
  await detail(page).getByRole("alertdialog").getByRole("button", { name: "되돌리기" }).click();
  await expect(detail(page)).toContainText("버전 1.0.0");
  await expect(detail(page)).toContainText("이 버전으로 되돌렸습니다.");

  await detail(page).locator('[data-key="market-updates"]').selectOption("pinned");
  await expect
    .poll(() => calls(page, "app.set_updates"))
    .toEqual([expect.objectContaining({ app: "market.clock", updates: "pinned" })]);
  await detail(page).getByRole("button", { name: "뒤로" }).click();
  await expect(page.locator(":focus")).toHaveAttribute("data-key", "apps-name-market.clock");
});

test("Update all reviews what asks more, with the market's notes, then updates each pinned (ADR 0933)", async ({
  page,
}) => {
  await openApps(page);
  const group = dialog(page).locator('[data-group="update-all"]');
  await expect(group).toContainText("업데이트 대기: 2개");
  await group.getByRole("button", { name: "모두 업데이트" }).click();
  const review = group.getByRole("alertdialog");
  await expect(review.locator('[data-app="market.weather"]')).toContainText(
    "Weather 2.0.0 → 2.1.0",
  );
  await expect(review).toContainText("api.weather.test");
  const notes = review.locator('[data-app="market.weather"] .market-notes-text');
  await expect(notes).toHaveText(
    "Hourly forecasts from a new source, api.weather.test.\n<b>Rain alerts</b> an hour ahead.",
  );
  await expect(review.locator("b")).toHaveCount(0);
  await expect(review).toContainText("그 밖의 1개 앱은 새 권한 없이 업데이트됩니다.");
  await expect(page.locator(":focus")).toHaveAttribute("data-key", "apps-update-cancel");
  expect(await calls(page, "app.install")).toEqual([]);

  await review.getByRole("button", { name: "2개 업데이트" }).click();
  await expect(group).toContainText("업데이트함: Clock, Weather");
  expect(await calls(page, "app.install")).toEqual([
    expect.objectContaining({
      id: "market.clock",
      sha256: "c".repeat(64),
      accept: [{ permission: "ui:notify" }],
    }),
    expect.objectContaining({ id: "market.weather", sha256: "e".repeat(64) }),
  ]);
  await expect(line(page, "market.weather")).toHaveText("마켓 앱 · 2.1.0");
});

test("a made app is removed only after its question", async ({ page }) => {
  await openApps(page);
  await row(page, "local.timer").getByRole("button", { name: "Focus timer", exact: true }).click();
  await expect(detail(page)).toContainText("2027년 1월 9일에 저장되었습니다.");
  await detail(page).getByRole("button", { name: "제거" }).click();
  const asked = detail(page).getByRole("alertdialog");
  await expect(asked).toContainText(
    "Focus timer 앱을 지울까요? 폴더가 삭제되며 되돌릴 수 없습니다.",
  );
  await asked.getByRole("button", { name: "취소" }).click();
  expect(await calls(page, "app.remove")).toEqual([]);
  await detail(page).getByRole("button", { name: "제거" }).click();
  await detail(page).getByRole("alertdialog").getByRole("button", { name: "제거" }).click();
  await expect(row(page, "local.timer")).toHaveCount(0);
  expect(await calls(page, "app.remove")).toEqual([
    { app: "local.timer", scope: { permission: "app:manage" } },
  ]);
});

for (const scheme of ["light", "dark"] as const)
  test(`at 360px in ${scheme}, the list and the detail stay inside the panel`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ colorScheme: scheme });
    await openShell(page, "?installed=1");
    await page.evaluate(
      (s) => window.__shell.desk.runtime.settings.set("desk.theme.scheme", s),
      scheme,
    );
    await expect(page.locator("html")).toHaveAttribute("data-scheme", scheme);
    await openApps(page, false);
    // Against the panel's own box, not the scrolling content's, whose padding hides a few pixels.
    const fits = () =>
      dialog(page)
        .locator(".settings-apps")
        .evaluate((el) => {
          const box = el.getBoundingClientRect();
          const parts = "button, input, select, p, h2, h3, section, .settings-group-rows";
          const out = [...el.querySelectorAll<HTMLElement>(parts)].filter((child) => {
            const r = child.getBoundingClientRect();
            return r.width > 0 && (r.left < box.left - 1 || r.right > box.right + 1);
          });
          return {
            wide: el.scrollWidth > el.clientWidth + 1,
            out: out.map((c) => `${c.tagName} ${c.className}`),
          };
        });
    expect(await fits()).toEqual({ wide: false, out: [] });
    const updates = dialog(page).locator('[data-group="update-all"]');
    await updates.getByRole("button", { name: "모두 업데이트" }).click();
    await expect(updates.getByRole("alertdialog")).toBeVisible();
    expect(await fits()).toEqual({ wide: false, out: [] });
    await updates.getByRole("button", { name: "취소" }).click();
    await row(page, "market.clock").getByRole("button", { name: "Clock" }).click();
    await expect(detail(page).getByRole("button", { name: "제거" })).toBeVisible();
    expect(await fits()).toEqual({ wide: false, out: [] });

    await detail(page).getByRole("button", { name: "뒤로" }).click();
    await row(page, "local.timer")
      .getByRole("button", { name: "Focus timer", exact: true })
      .click();
    await detail(page).getByRole("button", { name: "제거" }).click();
    const remove = detail(page).getByRole("alertdialog").getByRole("button", { name: "제거" });
    expect(ratio(await reads(remove))).toBeGreaterThanOrEqual(4.5);
    expect(await fits()).toEqual({ wide: false, out: [] });

    // Market's own removal question draws the same button (Settings' button reset once took its
    // text colour away from both).
    await page.evaluate(() => window.__shell.desk.runtime.commands.run("desk.market.open"));
    const entry = dialog(page).locator('.market-entry[data-entry="market.clock"]');
    await entry.getByRole("button", { name: "Clock" }).click();
    const market = dialog(page).locator('.market-detail[data-detail="market.clock"]');
    await market.getByRole("button", { name: "제거" }).click();
    const marketRemove = market.getByRole("alertdialog").getByRole("button", { name: "제거" });
    expect(ratio(await reads(marketRemove))).toBeGreaterThanOrEqual(4.5);
  });

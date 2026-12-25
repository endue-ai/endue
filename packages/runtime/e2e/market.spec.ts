import { expect, type Page, test } from "@playwright/test";

// Settings, Market (ADR 0107) on the views page, whose market answers this repository's market/views
// entries and two from a market that is not verified (fixture/market.ts). The page promises "What
// each would be allowed is shown first": Install asks before anything installs, and so does Remove.
// The views page draws Settings in Korean, the runtime's default.

async function openMarket(page: Page): Promise<void> {
  await page.goto("/views.html");
  await page.waitForFunction(() => window.__views !== undefined);
  await page.evaluate(() => window.__views.ready);
  await page.evaluate(() => window.__desk.runtime.apps?.ready);
  await page.evaluate(() => window.__desk.runtime.commands.run("desk.market.open"));
}

const installs = (page: Page) =>
  page.evaluate(
    () =>
      window.__desk.stub.log.filter((e) =>
        ["app.install", "app.remove", "app.go_back"].includes(e.request.method),
      ).length,
  );

test("Install asks first, saying what it would be allowed; Remove asks too", async ({ page }) => {
  await openMarket(page);
  const entry = page.locator('.market-entry[data-entry="market.week-ahead"]');
  await expect(entry).toBeVisible();
  await entry.getByRole("button", { name: "설치", exact: true }).click();
  const asked = entry.getByRole("alertdialog");
  await expect(asked).toContainText("요청하는 권한이 없습니다.");
  expect(await installs(page)).toBe(0);
  await asked.getByRole("button", { name: "취소" }).click();
  await expect(asked).toHaveCount(0);
  expect(await installs(page)).toBe(0);

  await entry.getByRole("button", { name: "설치", exact: true }).click();
  await entry.getByRole("alertdialog").getByRole("button", { name: "설치" }).click();
  await expect(entry).toContainText("설치됨");
  expect(await installs(page)).toBe(1);

  await entry.getByRole("button", { name: "제거" }).click();
  await expect(entry.getByRole("alertdialog")).toContainText("제거할까요?");
  expect(await installs(page)).toBe(1);
  await entry.getByRole("alertdialog").getByRole("button", { name: "제거" }).click();
  await expect(entry.getByRole("button", { name: "설치", exact: true })).toBeVisible();
  expect(await installs(page)).toBe(2);
});

test("Going back to the version an update replaced asks first (ADR 0912)", async ({ page }) => {
  await openMarket(page);
  const entry = page.locator('.market-entry[data-entry="market.clock"]');
  await expect(entry).toBeVisible();
  await entry.getByRole("button", { name: "1.0.0 버전으로 되돌리기" }).click();
  const asked = entry.getByRole("alertdialog");
  await expect(asked).toContainText("1.0.0 버전으로 되돌릴까요?");
  await expect(asked).toContainText("1.1.0 버전은 다시 권하지 않습니다");
  await asked.getByRole("button", { name: "취소" }).click();
  expect(await installs(page)).toBe(0);

  await entry.getByRole("button", { name: "1.0.0 버전으로 되돌리기" }).click();
  await entry.getByRole("alertdialog").getByRole("button", { name: "되돌리기" }).click();
  await expect(entry.getByRole("button", { name: "1.0.0 버전으로 되돌리기" })).toHaveCount(0);
  await expect(entry).toContainText("1.0.0");
  expect(await installs(page)).toBe(1);
});

test("Update notices are on, and turning them off stays off when the panel is drawn again (ADR 0913)", async ({
  page,
}) => {
  await openMarket(page);
  const box = page.getByRole("switch", { name: "앱 업데이트가 나오면 알려 주기" });
  await expect(box).toBeChecked();
  await expect(page.getByText("어떤 앱이 설치되어 있는지는 보내지 않습니다")).toBeVisible();
  await box.uncheck();
  const kept = () =>
    page.evaluate(() => window.__desk.runtime.settings.get("desk.market.update-notices"));
  expect(await kept()).toBe(false);
  await page.evaluate(() => window.__desk.runtime.commands.run("desk.settings.open"));
  await page.evaluate(() => window.__desk.runtime.commands.run("desk.market.open"));
  await expect(
    page.getByRole("switch", { name: "앱 업데이트가 나오면 알려 주기" }),
  ).not.toBeChecked();
});

test("An installed market app's detail keeps its version when asked (ADR 0914)", async ({
  page,
}) => {
  await openMarket(page);
  await expect(page.getByRole("switch", { name: "마켓 앱을 알아서 업데이트하기" })).toBeChecked();
  const entry = page.locator('.market-entry[data-entry="market.clock"]');
  await entry.getByRole("button", { name: "Clock" }).click();
  const detail = page.locator('.market-detail[data-detail="market.clock"]');
  const choice = detail.getByRole("combobox", { name: "업데이트" });
  await expect(choice).toHaveValue("automatic");
  await choice.selectOption("pinned");
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__desk.stub.log.filter((e) => e.request.method === "app.set_updates").length,
      ),
    )
    .toBe(1);
  await expect(detail.getByRole("combobox", { name: "업데이트" })).toHaveValue("pinned");
});

test("Search finds an app by what it can do and says so in the desk's language (ADR 0916)", async ({
  page,
}) => {
  await openMarket(page);
  const find = page.locator(".market-find");
  await find.fill("회의");
  const clock = page.locator('.market-entry[data-entry="market.clock"]');
  await expect(clock.locator(".market-does")).toHaveText("할 수 있는 일: 회의 시간 찾기");
  await expect(page.locator(".market-entry")).toHaveCount(1);
  const asked = await page.evaluate(() =>
    window.__desk.stub.log
      .filter((e) => e.request.method === "market.search")
      .map((e) => e.request.params as { query: string; language?: string }),
  );
  expect(asked.at(-1)).toMatchObject({ query: "회의", language: "ko" });

  // A command's words come before what only the letters meet, which shows no commands.
  await find.fill("ticket");
  const rows = page.locator(".market-entry");
  await expect(rows.first()).toHaveAttribute("data-entry", "acme.tracker");
  await expect(rows.first().locator(".market-does")).toHaveText(
    "할 수 있는 일: 티켓 옮기기 · 열린 티켓",
  );
});

test("At 360px an app's detail keeps Go back and Remove inside its card (ADR 0930)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openMarket(page);
  await page
    .locator('.market-entry[data-entry="market.clock"]')
    .getByRole("button", { name: "Clock" })
    .click();
  const detail = page.locator('.market-detail[data-detail="market.clock"]');
  await expect(detail.getByRole("button", { name: "제거" })).toBeVisible();
  const out = await detail.evaluate((card) => {
    const box = card.getBoundingClientRect();
    return [...card.querySelectorAll<HTMLElement>(".connection-actions button")]
      .filter((b) => b.getBoundingClientRect().right > box.right + 1)
      .map((b) => b.textContent);
  });
  expect(out).toEqual([]);
});

import { expect, type Page, test } from "@playwright/test";
import { openShell } from "./shell-helpers";

async function open(page: Page, query = "?core=1&platform=mac") {
  await page.goto(`/desk.html${query}`);
  await page.waitForFunction(() => window.__desk !== undefined);
  await page.evaluate(() => window.__desk.runtime.apps?.ready);
}
const dialog = (page: Page) => page.locator(".desk-settings");
const row = (page: Page, id: string) => dialog(page).locator(`[data-command="${id}"]`);

test.describe("core settings", () => {
  test("opens keyboard settings with Mod+/ and uses Control on other platforms", async ({
    page,
  }) => {
    await open(page, "?core=1&platform=other");
    await page.keyboard.press("Control+,");
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+/");
    // Input, at its Keyboard tab (ADR 0945).
    await expect(dialog(page).getByRole("heading", { name: "입력", exact: true })).toBeVisible();
    await expect(dialog(page).getByRole("tab", { name: "키보드", exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(row(page, "desk.settings.open").locator("kbd")).toHaveText("Ctrl+,");
    await dialog(page).getByRole("searchbox", { name: "설정 검색" }).fill("no such setting");
    await expect(dialog(page).getByRole("heading", { name: "검색 결과가 없습니다" })).toBeVisible();
  });

  test("opens without apps, searches categories, saves settings and restores focus", async ({
    page,
  }, info) => {
    await open(page);
    await expect(page.locator(".desk-surface")).toHaveCount(0);
    await page.getByRole("button", { name: "설정 열기", exact: true }).focus();
    await page.keyboard.press("Meta+,");
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByRole("heading", { name: "일반", exact: true })).toBeVisible();
    // The caret is in the search, the kit's own field with the window's one ring.
    const search = dialog(page).getByRole("searchbox", { name: "설정 검색" });
    await expect(search).toBeFocused();
    await expect(search).toHaveCSS("outline-style", "solid");
    await search.fill("화면");
    await expect(
      dialog(page).getByRole("heading", { name: "화면", exact: true, level: 1 }),
    ).toBeVisible();
    await dialog(page).getByRole("button", { name: "라이트 모드", exact: true }).click();
    await expect(page.locator("#desk")).toHaveAttribute("data-scheme", "light");
    await expect(dialog(page).getByRole("status")).toHaveText("모든 변경 사항 저장됨");
    await search.fill("");
    await page.screenshot({ path: info.outputPath("settings-light.png") });
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "설정 열기", exact: true })).toBeFocused();
    const stored = await page.evaluate(() => window.__deskStore);
    await open(page, `?core=1&platform=mac&store=${encodeURIComponent(JSON.stringify(stored))}`);
    await expect(page.locator("#desk")).toHaveAttribute("data-scheme", "light");
  });

  test("desk.keys.quit closes the window as Escape does, from any caller", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "설정 열기", exact: true }).focus();
    await page.keyboard.press("Meta+,");
    await expect(dialog(page)).toBeVisible();
    // The CLI, an agent or Eris runs the command; no key reaches the window's own handler.
    await page.evaluate(() => window.__desk.runtime.commands.run("desk.keys.quit"));
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "설정 열기", exact: true })).toBeFocused();
  });

  test("a press outside the window closes it, and one that only ends outside does not", async ({
    page,
  }) => {
    await open(page);
    await page.getByRole("button", { name: "설정 열기", exact: true }).focus();
    await page.keyboard.press("Meta+,");
    await expect(dialog(page)).toBeVisible();
    const box = await dialog(page).boundingBox();
    if (!box) throw new Error("the settings window has no box");
    const outside = { x: box.x / 2, y: box.y + box.height / 2 };
    // A selection dragged from the search field out past the window's edge: still open.
    const field = await dialog(page).getByRole("searchbox", { name: "설정 검색" }).boundingBox();
    if (!field) throw new Error("the search field has no box");
    await page.mouse.move(field.x + field.width / 2, field.y + field.height / 2);
    await page.mouse.down();
    await page.mouse.move(outside.x, outside.y, { steps: 4 });
    await page.mouse.up();
    await expect(dialog(page)).toBeVisible();
    // A press on a control inside leaves it open too.
    await dialog(page).getByRole("button", { name: "입력", exact: true }).click();
    await expect(dialog(page).getByRole("heading", { name: "입력", exact: true })).toBeVisible();
    // A press on the backdrop closes it, and the focus goes back where it was.
    await page.mouse.click(outside.x, outside.y);
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "설정 열기", exact: true })).toBeFocused();
  });

  test("a section's icon is its glyph alone: no tile and no colour of its own", async ({
    page,
  }) => {
    await open(page);
    await page.keyboard.press("Meta+,");
    await expect(dialog(page)).toBeVisible();
    const looks = await dialog(page)
      .locator(".settings-nav-item:not([aria-current]) > svg")
      .evaluateAll((icons) =>
        icons.map((icon) => {
          const style = getComputedStyle(icon);
          return `${style.backgroundColor} ${style.boxShadow} ${style.color}`;
        }),
      );
    expect(looks.length).toBeGreaterThan(5);
    // No background, no shadow, and one colour for them all.
    expect(new Set(looks).size).toBe(1);
    expect(looks[0]).toMatch(/^rgba\(0, 0, 0, 0\) none /);
  });

  test("records, confirms conflicts, clears and resets core bindings", async ({ page }, info) => {
    await open(page);
    await page.keyboard.press("Meta+,");
    await dialog(page)
      .getByRole("navigation")
      .getByRole("button", { name: "입력", exact: true })
      .click();
    const target = row(page, "desk.settings.open");
    await target.getByRole("button", { name: /바꾸기/ }).click();
    await page.keyboard.press("Control+Alt+j");
    await expect(target.locator("kbd")).toHaveText("⌃⌥J");
    await target.getByRole("button", { name: /바꾸기/ }).click();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeVisible();
    await expect(target.locator("kbd")).toHaveText("⌃⌥J");
    await target.getByRole("button", { name: /바꾸기/ }).click();
    await page.keyboard.press("Meta+/");
    await expect(dialog(page).locator(".settings-conflict")).toBeVisible();
    await expect(target.locator("kbd")).toHaveText("⌃⌥J");
    await dialog(page).getByRole("button", { name: "단축키 옮기기", exact: true }).click();
    await expect(target.locator("kbd")).toHaveText("⌘/");
    await expect(row(page, "desk.settings.keyboard")).toContainText("없음");
    await target.getByRole("button", { name: /지우기/ }).click();
    await expect(target.locator("kbd")).toHaveCount(0);
    await dialog(page).getByRole("button", { name: "모두 기본값으로", exact: true }).click();
    await expect(target.locator("kbd")).toHaveCount(0);
    await dialog(page).getByRole("button", { name: "되돌리기", exact: true }).click();
    await expect(target.locator("kbd")).toHaveText("⌘,");
    await expect(row(page, "desk.settings.keyboard").locator("kbd")).toHaveText("⌘/");
    await page.screenshot({ path: info.outputPath("settings-keyboard-dark.png") });
  });

  test("records a key sequence and asks before it shadows a shorter key", async ({ page }) => {
    await open(page);
    await page.keyboard.press("Meta+,");
    await dialog(page)
      .getByRole("navigation")
      .getByRole("button", { name: "입력", exact: true })
      .click();
    const target = row(page, "desk.settings.open");
    // A chord ends the key unless keys in force continue it; this records several in a row.
    await dialog(page)
      .getByRole("checkbox", { name: /여러 키를 차례로 기록/ })
      .check();
    await target.getByRole("button", { name: /바꾸기/ }).click();
    await page.keyboard.press("Meta+b");
    await page.keyboard.press("Meta+s");
    await expect(dialog(page).locator(".keys-note")).toHaveText("⌘B ⌘S — Enter로 저장");
    await page.keyboard.press("Enter");
    // ⌘B (desk.buffers.switch) would only wait for the next key: the screen says so first.
    const asking = dialog(page).locator(".settings-conflict");
    await expect(asking.locator(".keys-shadowed kbd")).toHaveText("⌘B");
    await expect(target.locator("kbd")).toHaveText("⌘,");
    await dialog(page).getByRole("button", { name: "단축키 옮기기", exact: true }).click();
    await expect(target.locator("kbd")).toHaveText(["⌘B", "⌘S"]);
    await expect(dialog(page).locator(".keys-conflicts")).toHaveCount(0);
  });

  test("setting controls work in a narrow window and retain keyboard focus", async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 700 });
    await open(page);
    await page.getByRole("button", { name: "설정 열기", exact: true }).click();
    await dialog(page)
      .getByRole("navigation")
      .getByRole("button", { name: "일반", exact: true })
      .click();
    const dnd = dialog(page).getByRole("switch", { name: "방해금지 모드" });
    await dnd.click();
    await expect(dnd).toBeChecked();
    await expect(dnd).toBeFocused();
    await dialog(page)
      .getByRole("navigation")
      .getByRole("button", { name: "화면", exact: true })
      .click();
    await dialog(page).getByRole("combobox", { name: "동작", exact: true }).selectOption("reduce");
    await expect(page.locator("#desk")).toHaveAttribute("data-motion", "reduce");
    expect(await dialog(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press("Meta+w");
    await expect(dialog(page)).toHaveCount(0);
  });

  test("bare typing and IME do not execute user shortcuts", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const runtime = window.__desk.runtime;
      runtime.settings.set("desk.keys.bindings", [{ key: "J", command: "desk.settings.open" }]);
      const input = document.createElement("input");
      input.id = "typing";
      document.querySelector("#desk")?.append(input);
    });
    await page.locator("#typing").fill("j");
    await page.locator("#typing").press("j");
    await expect(dialog(page)).toHaveCount(0);
    await page.evaluate(() =>
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: ",", metaKey: true, isComposing: true }),
      ),
    );
    await expect(dialog(page)).toHaveCount(0);
  });

  test("app settings are found, apply at once and come back after a restart", async ({ page }) => {
    const confirm = () =>
      page.evaluate(() => window.__desk.runtime.settings.get("desk.buffers.confirm-unsaved"));
    await open(page, "?platform=mac");
    await page.keyboard.press("Meta+,");
    // init.yaml is Advanced's (ADR 0945).
    await dialog(page)
      .getByRole("navigation")
      .getByRole("button", { name: "고급", exact: true })
      .click();
    await expect(dialog(page).getByRole("button", { name: "init.yaml 열기" })).toBeVisible();
    await dialog(page).getByRole("searchbox", { name: "설정 검색" }).fill("confirm unsaved");
    await expect(
      dialog(page).getByRole("heading", { name: "앱", exact: true, level: 1 }),
    ).toBeVisible();
    const box = dialog(page).getByRole("switch", { name: "Confirm unsaved" });
    await expect(box).toBeChecked();
    await box.uncheck();
    expect(await confirm()).toBe(false);
    await expect(dialog(page).getByRole("status")).toHaveText("모든 변경 사항 저장됨");
    const stored = await page.evaluate(() => window.__deskStore);
    await open(page, `?platform=mac&store=${encodeURIComponent(JSON.stringify(stored))}`);
    await expect.poll(confirm).toBe(false);
    await page.keyboard.press("Meta+,");
    await dialog(page)
      .getByRole("navigation")
      .getByRole("button", { name: "앱", exact: true })
      .click();
    await expect(dialog(page).getByRole("switch", { name: "Confirm unsaved" })).not.toBeChecked();
  });
});

// #158 findings 16 and 19: a fresh desk's Keyboard opens on no conflicts (the desk's own keys keep
// clear of ⇧⌘3/4/5) and on the commands that have a shortcut; ⌘/ puts the caret in their search, whose
// match is at the top; a conflict a person makes is said in words, not with a file path; and the
// palette's key leaves Settings for the palette.
test.describe("keyboard settings for a person", () => {
  const search = (page: Page) =>
    dialog(page).getByRole("searchbox", { name: "명령 또는 단축키 검색" });

  test("opens on no conflicts and the shortcuts, with the caret in their search", async ({
    page,
  }) => {
    await openShell(page);
    await page.keyboard.press("Meta+/");
    await expect(dialog(page).getByRole("heading", { name: "입력", exact: true })).toBeVisible();
    await expect(search(page)).toBeFocused();
    await expect(dialog(page).locator(".keys-conflicts")).toHaveCount(0);
    await expect(dialog(page).locator('[data-key="keys-view-shortcuts"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(row(page, "desk.shell.move-to-desktop-2").locator("kbd")).toHaveText("⌃⇧2");
    await expect(row(page, "desk.display.close-tab")).toHaveCount(0);
    // A search looks in every command and shows its match at the top of the pane.
    await page.keyboard.type("close-tab");
    const match = row(page, "desk.display.close-tab");
    await expect(match).toBeVisible();
    const pane = await dialog(page).locator(".settings-content").boundingBox();
    const found = await match.boundingBox();
    expect(found && pane && found.y + found.height <= pane.y + pane.height).toBe(true);
  });

  test("a conflict a person makes is said in words, without a file path", async ({ page }) => {
    await open(page);
    await page.keyboard.press("Meta+/");
    const target = row(page, "desk.settings.open");
    await target.getByRole("button", { name: /바꾸기/ }).click();
    await page.keyboard.press("Meta+Shift+3");
    await dialog(page).getByRole("button", { name: "그래도 지정", exact: true }).click();
    const conflict = dialog(page).locator(".keys-conflict");
    await expect(conflict).toHaveCount(1);
    await expect(conflict.locator("strong")).toHaveText("설정");
    await expect(conflict).toContainText("macOS가 이 키로 스크린샷을 찍습니다.");
    await expect(conflict.locator("small")).toHaveText("직접 지정");
    await expect(conflict).not.toContainText("/");
  });

  test("the palette's key closes Settings and opens the palette", async ({ page }) => {
    await open(page, "?platform=mac");
    await expect
      .poll(() => page.evaluate(() => window.__desk.runtime.commands.has("desk.palette.open")))
      .toBe(true);
    await page.keyboard.press("Meta+,");
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press("Meta+k");
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator('[data-surface="desk.palette"]')).toBeVisible();
    await expect(
      page.frameLocator('[data-surface="desk.palette"] iframe').getByTestId("query"),
    ).toBeFocused();
  });
});

// Settings, endue account (ADR 0130): the signed-in account's settings as endue keeps them, from
// account.* on the browser stub (src/bridge/account-stub.ts), as the core serves them.
test.describe("endue account settings", () => {
  test("shows the account from endue, saves a change there and follows the new name", async ({
    page,
  }, info) => {
    await open(page, "?core=1&platform=mac&account=1");
    await page.keyboard.press("Meta+,");
    const identity = dialog(page).locator('[data-key="settings-identity"]');
    await expect(identity).toContainText("Ada Lovelace");
    await expect(identity).toContainText("ada@example.com");
    await identity.click();
    await expect(
      dialog(page).getByRole("heading", { name: "endue 계정", exact: true, level: 1 }),
    ).toBeVisible();
    await expect(dialog(page).getByRole("textbox", { name: "이름" })).toHaveValue("Ada Lovelace");
    await expect(dialog(page).getByRole("combobox", { name: "endue.ai 표시 언어" })).toHaveValue(
      "en-US",
    );
    await expect(dialog(page).getByRole("combobox", { name: "시간대" })).toHaveValue("Asia/Seoul");
    await page.screenshot({ path: info.outputPath("settings-account.png") });

    const done = dialog(page).getByRole("switch", { name: "예약 완료" });
    await expect(done).not.toBeChecked();
    await done.check();
    const said = dialog(page).locator(".settings-account-status");
    await expect(said).toHaveText("endue 계정에 저장했습니다.");
    await expect(dialog(page).getByRole("switch", { name: "예약 완료" })).toBeChecked();

    await dialog(page).getByRole("textbox", { name: "이름" }).fill("Ada King");
    await dialog(page).getByRole("button", { name: "저장", exact: true }).click();
    await expect(dialog(page).locator('[data-key="account-shown-name"]')).toHaveText("Ada King");
    // account.changed carries the new name to the sidebar.
    await expect(identity).toContainText("Ada King");
  });

  test("Connections turns on the endue account's connectors and says what the desk may do", async ({
    page,
  }, info) => {
    // ADR 0407: off until the person turns it on, then the key's powers and the account's connectors.
    await open(page, "?core=1&platform=mac&account=1");
    await page.keyboard.press("Meta+,");
    await dialog(page).locator('[data-key="settings-connections"]').click();
    const section = dialog(page).locator("[data-endue-connectors]");
    await expect(section.getByRole("heading", { name: "endue 계정" })).toBeVisible();
    await expect(section).toContainText("켜기 전에는 endue에 아무것도 보내지 않습니다.");
    await page.screenshot({ path: info.outputPath("settings-endue-connectors-off.png") });

    await section.getByRole("button", { name: "켜기", exact: true }).click();
    await expect(section).toContainText("이 데스크가 할 수 있는 일: 읽기.");
    const rows = section.locator("[data-endue-connector]");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText("만료됐습니다. endue.ai에서 다시 연결하세요.");
    await expect(rows.nth(1).getByRole("button", { name: "endue.ai 열기" })).toBeVisible();
    await page.screenshot({ path: info.outputPath("settings-endue-connectors-on.png") });

    await section.getByRole("button", { name: "끄기", exact: true }).click();
    await expect(rows).toHaveCount(0);
    await expect(section.getByRole("button", { name: "켜기", exact: true })).toBeVisible();
  });

  test("signed out, it offers endue ID and shows the code to confirm", async ({ page }) => {
    await open(page, "?core=1&platform=mac&account=signedout");
    await page.keyboard.press("Meta+,");
    await dialog(page).getByRole("searchbox", { name: "설정 검색" }).fill("시간대");
    await expect(
      dialog(page).getByRole("heading", { name: "endue 계정", exact: true, level: 1 }),
    ).toBeVisible();
    await dialog(page).getByRole("button", { name: "endue ID로 로그인", exact: true }).click();
    await expect(dialog(page).locator('[data-key="account-code"]')).toHaveText("WDJB-MJHT");
    await expect(dialog(page).getByRole("button", { name: "브라우저 다시 열기" })).toBeVisible();
  });
});

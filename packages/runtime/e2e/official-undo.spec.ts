import { expect, type Page, test } from "@playwright/test";
import { OFFICIAL } from "./fixture/official";
import { openShell } from "./shell-helpers";

// The notice's Undo of an official app Eris installed at once (ADR 0901), pressed as the person
// presses it, on the shell page with Docker on this release's list (fixture/official.ts), in Korean.
// The core hands Eris's desk.market.install to the runtime marked `officialAsked`, as it does for
// the app it offered for the person's own words in that turn: Docker installs with what it declares
// and no review, the status line names it with Undo, and Settings › Apps lists it with its grants.
// Undo takes the app and every grant back, and Eris may not install it again that day. The old
// notice stays in the notification centre: its Undo, pressed once the person has installed the app
// again themselves, leaves their install and its grants and says where to remove it (#1984).

const MANAGE_PERMS = { permission: "perm:manage" } as const;
const status = (page: Page) => page.locator("footer.desk-status");
const dialog = (page: Page) => page.locator(".desk-settings");
const row = (page: Page) => dialog(page).locator(`[data-app-row="${OFFICIAL}"]`);
const calls = (page: Page, method: string) =>
  page.evaluate(
    (m) =>
      window.__shell.stub.log.filter((e) => e.request.method === m).map((e) => e.request.params),
    method,
  );
/** What the runtime answered the core for invocation `id`: the first answer it sent. */
const answer = (page: Page, id: string) =>
  page.evaluate(
    (id) =>
      window.__shell.stub.log
        .map((e) => e.request)
        .find(
          (r) =>
            r.method === "cmd.answer" &&
            (r.params as { invocationId?: string }).invocationId === id,
        )?.params,
    id,
  );
/** What the core answers `method`, asked as the desk. */
const core = <T>(page: Page, method: string, params: Record<string, unknown>) =>
  page.evaluate(
    async ([method, params]) => {
      const answer = await window.__shell.stub.call({ id: 990, method, params } as never);
      return (answer as { result?: unknown }).result;
    },
    [method, params] as const,
  ) as Promise<T>;
const grants = async (page: Page) =>
  (
    await core<{ grants: Array<{ grant: { permission: { permission: string } } }> }>(
      page,
      "perm.list",
      { caller: OFFICIAL, scope: MANAGE_PERMS },
    )
  ).grants.map((g) => g.grant.permission.permission);
const held = async (page: Page) =>
  (
    await core<{ apps: Array<{ id: string }> }>(page, "app.list", {
      scope: { permission: "app:manage" },
    })
  ).apps.some((a) => a.id === OFFICIAL);
/** Eris's install, as the core hands it over for the person's own words. */
const erisInstalls = (page: Page, invocationId: string) =>
  page.evaluate(
    ([invocationId, id]) =>
      window.__shell.stub.emit({
        event: "cmd.invoked",
        data: {
          invocationId,
          id: "desk.market.install",
          caller: "agent:eris",
          args: { kind: "app", id },
          officialAsked: true,
        },
      }),
    [invocationId, OFFICIAL] as const,
  );

test("Undo on the notice takes back an official app Eris installed at once, with its grants", async ({
  page,
}) => {
  await openShell(page, "?official=1");
  expect(await held(page)).toBe(false);

  await erisInstalls(page, "eris-1");
  // No review: the release's bundle with the permissions it declares, Eris named as who asked.
  await expect(status(page)).toContainText("Docker 앱을 설치했습니다");
  const [install] = await calls(page, "app.install");
  expect(install).toMatchObject({
    id: OFFICIAL,
    sha256: "d".repeat(64),
    why: "eris",
    accept: [
      { permission: "proc:spawn", commands: ["docker"] },
      { permission: "ui:notify" },
      { permission: "shell:open", schemes: ["http", "https"] },
    ],
  });
  await expect
    .poll(() => answer(page, "eris-1"))
    .toMatchObject({
      result: {
        id: OFFICIAL,
        installed: true,
        official: true,
        commands: [{ id: "endue.docker.containers", title: "Docker: containers" }],
      },
    });
  expect(await held(page)).toBe(true);
  expect(await grants(page)).toEqual(["proc:spawn", "ui:notify", "shell:open"]);
  await expect(dialog(page)).toHaveCount(0);

  // Settings › Apps says it is an official app Eris installed.
  await page.keyboard.press("Meta+Shift+X");
  await expect(row(page)).toContainText("공식 앱 · 0.1.0");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();

  // The person presses Undo on the notice: the app and every grant go.
  await status(page).locator(".desk-status-action", { hasText: "실행 취소" }).click();
  await expect
    .poll(() => calls(page, "app.remove"))
    .toEqual([{ app: OFFICIAL, scope: { permission: "app:manage" } }]);
  await expect.poll(() => held(page)).toBe(false);
  expect(await grants(page)).toEqual([]);
  await page.keyboard.press("Meta+Shift+X");
  await expect(dialog(page).locator('[data-group="installed"]')).toBeVisible();
  await expect(row(page)).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Undo is the person's no for the day: Eris's next install of it is refused, and nothing lands.
  await erisInstalls(page, "eris-2");
  await expect
    .poll(() => answer(page, "eris-2"))
    .toMatchObject({
      error: { code: "failed", message: expect.stringContaining("declined endue.docker today") },
    });
  expect(await calls(page, "app.install")).toHaveLength(1);
  expect(await held(page)).toBe(false);
});

test("a stale Undo in the notification centre leaves an install the person made since", async ({
  page,
}) => {
  await openShell(page, "?official=1");
  await erisInstalls(page, "eris-1");
  await expect(status(page)).toContainText("Docker 앱을 설치했습니다");
  await status(page).locator(".desk-status-action", { hasText: "실행 취소" }).click();
  await expect.poll(() => held(page)).toBe(false);

  // The person installs it themselves, as Settings › Market does: the release's bundle, no why.
  await core(page, "app.install", {
    id: OFFICIAL,
    market: "https://releases.endue.test/v1/apps.json",
    accept: [
      { permission: "proc:spawn", commands: ["docker"] },
      { permission: "ui:notify" },
      { permission: "shell:open", schemes: ["http", "https"] },
    ],
    sha256: "d".repeat(64),
    scope: { permission: "app:manage" },
  });
  expect(await held(page)).toBe(true);

  // The old notice's Undo, pressed from the history, leaves their install and says where it goes.
  await page.keyboard.press("Meta+Shift+n");
  const old = page
    .getByRole("dialog")
    .getByRole("listitem")
    .filter({ hasText: "Docker 앱을 설치했습니다" });
  await old.getByRole("button", { name: "실행 취소" }).click();
  await page.keyboard.press("Escape");
  await expect(status(page)).toContainText(
    "Docker 앱은 그 뒤 다시 설치되었습니다. 지우려면 설정 › 앱에서 하세요.",
  );
  expect(await calls(page, "app.remove")).toHaveLength(1);
  expect(await held(page)).toBe(true);
  expect(await grants(page)).toEqual(["proc:spawn", "ui:notify", "shell:open"]);
});

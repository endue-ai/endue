// Safe mode, quarantine and the state files kept broken (ADR 0061), on the stubs: safe-mode.html
// mounts the shell as a start that found something, and keeps the core's store in localStorage so a
// reload is one more desk start.
import { expect, type Page, test } from "@playwright/test";
import { DESK } from "./shell-helpers";

test.use({ viewport: DESK });

interface SafePage {
  desk: {
    ready: Promise<void>;
    runtime: {
      settings: { set(key: string, value: unknown): void };
      commands: { run(id: string, args?: unknown): Promise<unknown> };
    };
  };
  page: { relaunched: number };
  core: {
    opened(): Array<{ target: string; reveal: boolean }>;
    client: {
      call(method: "store.set", params: { key: string; value: unknown }): Promise<unknown>;
    };
  };
  store: { get(key: string): unknown };
}

const THROWS = "test.throws";

async function open(page: Page, query: string, lang = "en"): Promise<void> {
  await page.goto(`/safe-mode.html?lang=${lang}&${query}`);
  await page.waitForFunction(() => "__safe" in window);
  await page.evaluate(() => (window as unknown as { __safe: SafePage }).__safe.desk.ready);
}

const stored = (page: Page, key: string) =>
  page.evaluate((k) => (window as unknown as { __safe: SafePage }).__safe.store.get(k), key);
const reveals = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __safe: SafePage }).__safe.core
      .opened()
      .filter((o) => o.reveal)
      .map((o) => o.target),
  );
const status = (page: Page) => page.locator("footer.desk-status");
const action = (page: Page, label: string) =>
  status(page).locator(".desk-status-action", { hasText: label });
const surface = (page: Page, id: string) => page.locator(`.desk-surface[data-surface="${id}"]`);

test("safe mode: a badge with Start normally, and only the desk's own policies run", async ({
  page,
}) => {
  await open(page, "safe=asked&held=desk.palette");
  const badge = page.locator('[data-layer="system"] .safe-badge');
  await expect(badge).toBeVisible();
  await expect(badge).toContainText("Safe mode");
  await expect(surface(page, "desk.palette")).toHaveCount(0);
  await expect(status(page).locator(".desk-status-action")).toHaveCount(0);

  await badge.getByRole("button", { name: "Start normally" }).click();
  await page.waitForFunction(
    () => (window as unknown as { __safe: SafePage }).__safe.page.relaunched === 1,
  );
});

test("a crash-loop start names the apps it held off", async ({ page }) => {
  await open(page, "safe=crash-loop&held=endue.notes,endue.terminal");
  await expect(status(page)).toContainText("endue started in safe mode");
  await expect(status(page)).toContainText("endue.notes, endue.terminal");
  await expect(action(page, "Start normally")).toBeVisible();
});

// #163 (draft 09 #8): the badge's button had the badge's own warning colour as its text, the badge lay
// on Eris, and the notice was cut by the app's bottom edge. With each thing in one place (ADR 0816)
// the notice is the line at the very top, above the place Eris has at the top centre. With five
// places (the default, ADR 0841) it stands under her seat, in the top of that place: clear of her
// here, where she rests out of sight, and over her on a desk that shows her at the top centre.
const EDGES = ["eris", "one"] as const;
for (const [viewport, edges] of [DESK, { width: 1024, height: 500 }].flatMap((v) =>
  EDGES.map((e) => [v, e] as const),
)) {
  test(`at ${viewport.width}×${viewport.height} with ${edges} the badge and its notice can be read, in sight and off Eris`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await open(page, "safe=crash-loop&held=endue.notes,endue.terminal");
    await expect(page.locator("#desk")).toHaveAttribute("data-edges", "eris");
    if (edges === "one") {
      await page.evaluate(() =>
        (window as unknown as { __safe: SafePage }).__safe.desk.runtime.settings.set(
          "desk.shell.edges",
          "one",
        ),
      );
      await expect(page.locator("#desk")).toHaveAttribute("data-edges", "one");
    }
    const badge = page.locator('[data-layer="system"] .safe-badge');
    await expect(badge).toBeVisible();
    const look = (selector: string) =>
      page.locator(selector).evaluate((el) => {
        const style = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return {
          color: style.color,
          background: style.backgroundColor,
          r: [r.x, r.y, r.width, r.height],
        };
      });
    const button = await look('[data-layer="system"] .safe-badge-button');
    expect(button.color).not.toBe(button.background);
    const action = await look("footer.desk-status .desk-status-action");
    expect(action.color).not.toBe(action.background);

    const meet = (a: number[], b: number[]) =>
      (a[0] ?? 0) < (b[0] ?? 0) + (b[2] ?? 0) &&
      (b[0] ?? 0) < (a[0] ?? 0) + (a[2] ?? 0) &&
      (a[1] ?? 0) < (b[1] ?? 0) + (b[3] ?? 0) &&
      (b[1] ?? 0) < (a[1] ?? 0) + (a[3] ?? 0);
    const [eris, safe, notice] = await Promise.all(
      [".eris", '[data-layer="system"] .safe-badge', "footer.desk-status"].map(
        async (s) => (await look(s)).r,
      ),
    );
    expect(meet(safe as number[], eris as number[]), "the badge lies on Eris").toBe(false);
    const seen = await page
      .locator(".eris")
      .evaluate((el) => getComputedStyle(el).visibility !== "hidden");
    if (edges === "one") {
      expect(meet(notice as number[], eris as number[]), "the notice lies on Eris").toBe(false);
    } else {
      const seat = (await look(".eris-seat")).r as number[];
      expect(
        (notice?.[1] ?? 0) >= (seat[1] ?? 0) + (seat[3] ?? 0),
        "the notice is under her seat",
      ).toBe(true);
      expect(
        seen && meet(notice as number[], eris as number[]),
        "the notice lies on Eris in sight",
      ).toBe(false);
    }
    expect(meet(notice as number[], safe as number[]), "the notice lies on the badge").toBe(false);
    const [x, y, w, h] = notice as [number, number, number, number];
    expect(x >= 0 && y >= 0 && x + w <= viewport.width && y + h <= viewport.height).toBe(true);

    // The whole explanation, with every app it held off, once it is pointed at.
    const text = page.locator("footer.desk-status .desk-status-text");
    await text.hover();
    await expect.poll(() => text.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(text).toContainText("endue.notes, endue.terminal");
  });
}

test("each state file kept broken gets one notice, and Show in file manager reveals it", async ({
  page,
}) => {
  await open(page, "broken=store.json,apps.json");
  await expect(status(page)).toContainText("apps.json could not be read");
  await action(page, "Show in file manager").click();
  await expect(status(page)).toContainText("store.json could not be read");
  await action(page, "Show in file manager").click();
  await expect(status(page).locator(".desk-status-action")).toHaveCount(0);
  expect(await reveals(page)).toEqual(["/data/apps.json.broken", "/data/store.json.broken"]);
});

test("a session that fails to restore starts an empty desk and says so", async ({ page }) => {
  await open(page, "session=torn");
  await expect(status(page)).toContainText("The saved session could not be read");
  expect(await stored(page, "session.broken")).toEqual({ version: 1, files: "torn" });
  // The torn record is gone from `session`: the empty desk may have saved its own by now.
  expect(await stored(page, "session")).not.toEqual({ version: 1, files: "torn" });
  await action(page, "Show in file manager").click();
  expect(await reveals(page)).toEqual(["/data/store.json"]);
});

/** Load the page as one more desk start and wait until test.throws's failure is counted. */
async function failingStart(page: Page, starts: number): Promise<void> {
  if (starts === 1) await open(page, "throws=1");
  else {
    await page.reload();
    await page.waitForFunction(() => "__safe" in window);
  }
  await page.waitForFunction(
    ([id, n]) => {
      const store = (window as unknown as { __safe: SafePage }).__safe.store;
      const failures = store.get("apps.failures") as Record<string, { starts: number }>;
      const quarantined = (store.get("apps.quarantined") ?? []) as unknown[];
      return failures?.[id]?.starts === n || (n === 3 && quarantined.length === 1);
    },
    [THROWS, starts] as const,
  );
}

test("a frame that fails three starts in a row is quarantined, and stays off", async ({ page }) => {
  await failingStart(page, 1);
  await expect(status(page).locator(".desk-status-action")).toHaveCount(0);
  await failingStart(page, 2);
  await failingStart(page, 3);
  await expect(status(page)).toContainText("Throws is off: it failed to start three times");
  await expect(action(page, "Turn on again")).toBeVisible();
  await expect(surface(page, THROWS)).toHaveCount(0);
  expect(await stored(page, "apps.quarantined")).toEqual([
    expect.objectContaining({ id: THROWS, version: "0.1.0" }),
  ]);

  // The next start holds it off, quietly.
  await page.reload();
  await page.waitForFunction(() => "__safe" in window);
  await page.evaluate(() => (window as unknown as { __safe: SafePage }).__safe.desk.ready);
  await expect(surface(page, THROWS)).toHaveCount(0);
  await expect(status(page).locator(".desk-status-action")).toHaveCount(0);
});

test("Turn on again lets the app go and mounts it again", async ({ page }) => {
  for (const start of [1, 2, 3]) await failingStart(page, start);
  await action(page, "Turn on again").click();
  await expect(surface(page, THROWS)).toHaveCount(1);
  await page.waitForFunction(
    () =>
      (
        (window as unknown as { __safe: SafePage }).__safe.store.get("apps.quarantined") as
          | unknown[]
          | undefined
      )?.length === 0,
  );
});

// A core that saves no record: the desk's own parts write theirs as it starts (its preferences, its
// session) and let the failure go. One notice says it for all of them in the person's language, in
// sight in a small window, and is not said again in this run once it is dismissed.
for (const [lang, title, why] of [
  ["en", "endue could not save its records", "The disk is full."],
  ["ko", "endue가 기록을 저장하지 못했습니다", "디스크가 가득 찼습니다."],
] as const) {
  test(`records the core does not save are told once, in sight, in ${lang}`, async ({ page }) => {
    const viewport = { width: 1024, height: 500 };
    await page.setViewportSize(viewport);
    await open(page, "full=1&settle=1", lang);
    await expect(status(page)).toHaveAttribute("data-level", "error");
    await expect(status(page)).toContainText(`${title} — ${why}`);
    const told = () =>
      page.evaluate(async (said) => {
        const { desk } = (window as unknown as { __safe: SafePage }).__safe;
        const notices = await desk.runtime.commands.run("desk.notify.history", { show: false });
        return (notices as Array<{ title: string }>).filter((n) => n.title === said).length;
      }, title);
    expect(await told()).toBe(1);

    await expect(status(page)).toHaveCSS("opacity", "1");
    const box = await status(page).boundingBox();
    const [x, y, w, h] = [box?.x ?? -1, box?.y ?? -1, box?.width ?? 0, box?.height ?? 0];
    expect(x >= 0 && y >= 0 && x + w <= viewport.width && y + h <= viewport.height).toBe(true);
    // The whole of it, with what is at stake, once it is pointed at.
    const text = status(page).locator(".desk-status-text");
    await text.hover();
    await expect.poll(() => text.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

    await status(page).locator(".desk-status-dismiss").click();
    await expect(status(page)).not.toHaveAttribute("data-level", "error");
    // The next record that is not saved is no news.
    await page.evaluate(() =>
      (window as unknown as { __safe: SafePage }).__safe.core.client
        .call("store.set", { key: "recent-files", value: [] })
        .catch(() => {}),
    );
    expect(await told()).toBe(1);
    await expect(status(page)).not.toHaveAttribute("data-level", "error");
  });
}

import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell, step } from "./shell-helpers";

// What stands under her seat on the default desk stands in one column (`shell/under-seat.ts`): her
// task panel, a sweep's bar, her answers, her briefing, then a notice's line with the pending keys
// under it. None lies on another and each takes its own press, however long the words are, on the
// smallest window too. The panel of past notices is a popover over the column.
test.use({ viewport: DESK });

/** An agent's long answer, as the desk tells of it, and the same length in Korean. */
const LONG = {
  title: "claude — 완료",
  body: "You chose to keep postponing, so I left the release as it is. Making the downloads public, and I've written down what is left to do before the next one goes out to everybody who asked for it. 남은 일은 메모에 적어 두었고 다음 배포 전에 다시 알려 드릴게요. 그때까지는 아무것도 바꾸지 않아요.",
};

interface Box {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

async function open(page: Page, query = "") {
  await openShell(page, `?lang=ko&reduced=1&shellEdges=default&platform=mac${query}`);
  await step(page, 100);
}

const run = (page: Page, id: string, args: unknown = {}) =>
  page.evaluate(([command, given]) => window.__shell.desk.runtime.commands.run(command, given), [
    id,
    args,
  ] as const);

/** A notice that stays until it is dismissed: one with something to press. */
const notice = (page: Page, said = LONG) =>
  page.evaluate((input) => {
    window.__shell.desk.runtime.notify({
      ...input,
      caller: "desk",
      level: "info",
      actions: [{ label: "열기", command: "desk.eris.answers.show" }],
    });
  }, said);

const ROWS = {
  type: "rows",
  items: ["내려받기", "공개한 날", "남은 일"].map((label, i) => ({ label, value: i + 1 })),
};
/** Her answers, a line and `parts` tables of three rows each. */
async function answers(page: Page, count: number, parts = 1) {
  for (let i = 1; i <= count; i++)
    await run(page, "desk.eris.card", {
      title: `답 ${i}`,
      seconds: 120,
      blocks: [{ type: "lead", text: "내려받기를 공개했어요." }, ...Array(parts).fill(ROWS)],
    });
  await step(page, 100);
}

/**
 * Where each of `selectors` that shows is drawn. The column hears a new height in the frame that
 * draws it (`shell/under-seat.ts`), so what was asked just before is read once that frame is over.
 */
const boxes = (page: Page, ...selectors: string[]) =>
  page.evaluate(async (list) => {
    for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
    const out: Box[] = [];
    for (const name of list)
      for (const el of document.querySelectorAll<HTMLElement>(name)) {
        const { x, y, width: w, height: h } = el.getBoundingClientRect();
        if (el.checkVisibility({ visibilityProperty: true }) && w && h)
          out.push({ name, x, y, w, h });
      }
    return out;
  }, selectors);

const lies = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** Which of `all` lie on one another. */
const collisions = (all: Box[]) =>
  all.flatMap((a, i) =>
    all.slice(i + 1).flatMap((b) => (lies(a, b) ? [`${a.name} on ${b.name}`] : [])),
  );

const SEAT = ".eris-seat";
const PLACE = ".eris-answers";
const LINE = ".desk-status[data-level]";
/** The talk line, and the lines to try over it in a desk's first week. */
const TALK = [".talk-pill", ".talk-try"] as const;
const one = async (page: Page, selector: string) => {
  const [box] = await boxes(page, selector);
  if (!box) throw new Error(`${selector} does not show`);
  return box;
};
/** Whether a press at the middle of each reaches it. */
const presses = (page: Page, ...selectors: string[]) =>
  page.evaluate(
    (list) =>
      list.map((selector) => {
        const el = document.querySelector<HTMLElement>(selector);
        const r = el?.getBoundingClientRect();
        const hit = r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !!hit && !!el?.contains(hit);
      }),
    selectors,
  );

test("a notice stands under her folded answers, and each takes its own press", async ({
  page,
}, info) => {
  await open(page);
  await answers(page, 4);
  await page.locator(".ea-fold").click();
  await notice(page);
  await expect(page.locator(LINE)).toContainText("claude — 완료");
  await page.screenshot({ path: info.outputPath("folded.png") });
  await expect(page.locator(".ea-pill-text")).toHaveText("Eris의 답 · 4");
  expect(collisions(await boxes(page, SEAT, PLACE, LINE, ...TALK))).toEqual([]);
  // The pill keeps its place under the seat; the notice is right under it.
  const [seat, pill, line] = [await one(page, SEAT), await one(page, PLACE), await one(page, LINE)];
  expect(pill.y - (seat.y + seat.h)).toBe(8);
  expect(line.y - (pill.y + pill.h)).toBe(8);
  const [ACTION, DISMISS] = [".desk-status-action", ".desk-status-dismiss"];
  expect(await presses(page, ".ea-pill", ACTION, DISMISS)).toEqual([true, true, true]);

  // A press on the pill opens her answer: the notice makes way, still in sight, over the talk line.
  await page.locator(".ea-pill").click();
  await page.screenshot({ path: info.outputPath("open.png") });
  await expect(page.locator(PLACE)).toHaveAttribute("data-state", "open");
  expect(collisions(await boxes(page, SEAT, PLACE, LINE, ...TALK))).toEqual([]);
  expect((await one(page, PLACE)).y).toBe(pill.y);
  expect(await presses(page, ".ea-fold", ACTION, DISMISS)).toEqual([true, true, true]);

  await page.locator(".ea-fold").click();
  expect((await one(page, LINE)).y).toBe(line.y);
  await page.locator(DISMISS).click();
  await expect(page.locator(LINE)).toHaveCount(0);
});

test("under a tall answer on a small window the notice still shows, over the talk line", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1024, height: 500 });
  await open(page);
  await answers(page, 2, 8);
  await notice(page);
  await page.screenshot({ path: info.outputPath("small.png") });
  // Taller than its room: it scrolls inside its own card.
  const room = await page.locator(".ea-body").evaluate((el) => [el.scrollHeight, el.clientHeight]);
  expect(room[0]).toBeGreaterThan((room[1] ?? 0) + 100);
  expect(collisions(await boxes(page, SEAT, PLACE, LINE, ...TALK))).toEqual([]);
  // Pointed at, it opens where it stands to read the whole of its text, clear of the talk line.
  await page.locator(".desk-status-text").hover();
  await page.screenshot({ path: info.outputPath("small-whole.png") });
  expect((await one(page, LINE)).h).toBeGreaterThan(50);
  expect(collisions(await boxes(page, SEAT, PLACE, LINE, ".talk-pill"))).toEqual([]);
});

test("a notice's picture stands under it, and beside it where a tall answer leaves no room", async ({
  page,
}, info) => {
  const PICTURE = ".desk-status-picture";
  await open(page);
  await answers(page, 2, 5);
  // The first screen of an app she offers to install (ADR 0958), as large as the desk draws one.
  await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 480, height: 560 });
    window.__shell.desk.runtime.notify({
      ...{ caller: "desk", title: "앱을 다 만들었어요: 식비 기록", level: "success" },
      actions: [{ label: "설치", command: "desk.eris.answers.show" }],
      picture: { src: canvas.toDataURL("image/png"), alt: "식비 기록", width: 480, height: 560 },
    });
  });
  await expect(page.locator(`${PICTURE} img`)).toBeVisible();
  await page.screenshot({ path: info.outputPath("picture-beside.png") });
  expect(collisions(await boxes(page, SEAT, PLACE, LINE, PICTURE, ...TALK))).toEqual([]);
  expect((await one(page, PICTURE)).x).toBeGreaterThan((await one(page, LINE)).x);

  await page.locator(".ea-fold").click();
  await page.screenshot({ path: info.outputPath("picture-under.png") });
  expect(collisions(await boxes(page, SEAT, PLACE, LINE, PICTURE, ...TALK))).toEqual([]);
  const [line, picture] = [await one(page, LINE), await one(page, PICTURE)];
  expect(picture.y - (line.y + line.h)).toBe(8);
  expect(picture.x + picture.w / 2).toBeCloseTo(line.x + line.w / 2, 0);
});

test("a notice stands under her tasks while they are open", async ({ page }, info) => {
  await open(page);
  await answers(page, 1);
  await notice(page);
  await page.locator(".eris-seat-button").click();
  await step(page, 400);
  await page.screenshot({ path: info.outputPath("tasks.png") });
  await expect(page.locator(".task-panel")).toBeVisible();
  expect(collisions(await boxes(page, SEAT, ".task-panel", PLACE, LINE, ...TALK))).toEqual([]);
  await page.locator(".eris-seat-button").click();
  await step(page, 400);
  await expect(page.locator(".task-panel")).toBeHidden();
  const [pill, line] = [await one(page, PLACE), await one(page, LINE)];
  expect(line.y - (pill.y + pill.h)).toBe(8);
});

test("the past notices show alone, and what they covered comes back as it was", async ({
  page,
}, info) => {
  await open(page);
  await answers(page, 2);
  await notice(page);
  const before = await boxes(page, SEAT, PLACE, LINE);
  await run(page, "desk.notify.history", { show: true });
  const past = page.locator(".desk-notify-centre");
  await expect(past).toBeVisible();
  await page.screenshot({ path: info.outputPath("past.png") });
  expect((await boxes(page, SEAT, PLACE, LINE)).map((b) => b.name)).toEqual([SEAT]);
  await expect(past.getByRole("listitem")).toContainText(["claude — 완료"]);
  await page.keyboard.press("Escape");
  await expect(past).toBeHidden();
  expect(await boxes(page, SEAT, PLACE, LINE)).toEqual(before);
});

const COLUMN = [SEAT, ".sweep-bar", PLACE, ".eris-briefing", LINE, ".desk-keys-pending"];
/** Of the column just `names` show, from the top down in its order, none on another. */
async function stands(page: Page, ...names: string[]) {
  const now = await boxes(page, ...COLUMN);
  expect(collisions(now)).toEqual([]);
  expect(now.map((b) => b.name)).toEqual(COLUMN.filter((name) => names.includes(name)));
  expect([...now].sort((a, b) => a.y - b.y)).toEqual(now);
}
/** Her answers folded and a notice: what the column holds most of the day. */
async function usual(page: Page) {
  await open(page);
  await answers(page, 3);
  await page.locator(".ea-fold").click();
  await notice(page);
}

test("her briefing stands under her answers, and a press on the notice under it lands", async ({
  page,
}, info) => {
  await usual(page);
  await run(page, "desk.briefing.show");
  await page.screenshot({ path: info.outputPath("briefing.png") });
  await stands(page, SEAT, PLACE, ".eris-briefing", LINE);
  // A press anywhere takes the briefing away at once: the notice pressed is still under it.
  await page.locator(".desk-status-dismiss").click();
  await stands(page, SEAT, PLACE);
});

test("the pending keys show under the notice", async ({ page }, info) => {
  await usual(page);
  await page.evaluate(() =>
    window.__shell.desk.runtime.settings.set("desk.keys.bindings", [
      { key: "Mod+K Mod+S", command: "desk.settings.open" },
    ]),
  );
  await page.keyboard.press("Meta+K");
  await page.screenshot({ path: info.outputPath("keys.png") });
  await expect(page.locator(".desk-keys-pending")).toContainText("⌘K");
  await stands(page, SEAT, PLACE, LINE, ".desk-keys-pending");
  // With no notice they take its place, right under what stands there.
  await page.locator(".desk-status-dismiss").click();
  await stands(page, SEAT, PLACE, ".desk-keys-pending");
  const [pill, keys] = [await one(page, PLACE), await one(page, ".desk-keys-pending")];
  expect(keys.y - (pill.y + pill.h)).toBe(8);
});

test("a sweep's bar stands right under the seat, its tools on one line", async ({ page }, info) => {
  await usual(page);
  // The third desktop of the fixture holds a window.
  await run(page, "desk.shell.desktop-3");
  await step(page, 600);
  await page.keyboard.down("Meta");
  await page.mouse.move(300, 700);
  await page.mouse.down();
  await page.mouse.move(1000, 200, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up("Meta");
  await expect(page.locator(".sweep-bar .btn").first()).toBeVisible();
  await page.screenshot({ path: info.outputPath("sweep.png") });
  await stands(page, SEAT, ".sweep-bar", PLACE, LINE);
  expect((await one(page, ".sweep-bar")).h).toBeLessThan(60);
});

test("a notice under the pointer stays where it is until the pointer leaves it", async ({
  page,
}) => {
  await open(page);
  await answers(page, 1);
  await notice(page, { title: "저장했어요", body: "보고서.md" });
  const under = await one(page, LINE);
  await page.locator(".desk-status-action").hover();
  // Her answer folds by itself: a press on its way to the notice must not land beside it.
  await page.locator(".ea-fold").evaluate((el) => (el as HTMLElement).click());
  await expect(page.locator(PLACE)).toHaveAttribute("data-state", "folded");
  expect((await one(page, LINE)).y).toBe(under.y);
  await page.mouse.move(20, 450);
  await expect.poll(async () => (await one(page, LINE)).y).toBeLessThan(under.y);
  expect(collisions(await boxes(page, SEAT, PLACE, LINE))).toEqual([]);
});

test("with the edges at one or all a notice keeps its line at the top", async ({ page }) => {
  await open(page);
  await answers(page, 2);
  await notice(page, { title: "저장했어요", body: "보고서.md" });
  for (const edges of ["one", "all"]) {
    await page.evaluate(
      (value) => window.__shell.desk.runtime.settings.set("desk.shell.edges", value),
      edges,
    );
    const [line, place] = [await one(page, LINE), await one(page, PLACE)];
    expect(line.y).toBe(8);
    expect(lies(line, place)).toBe(false);
  }
});

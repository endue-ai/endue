import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell, step } from "./shell-helpers";

// The threads of Eris's work (ADR 0760) on the real desk: a task's calls to one app are one thread
// in her gold to that app's window, it grows out, stays while she is there, fades to 0.4 once done
// with, and runs back into her when the task ends; a failed place is cut, red. None leaves her
// before she has read the line, as her errands wait. What draws the threads reads them from the
// store, as these tests do.
test.use({ viewport: DESK });

/** How long the line's trail flies into her (trail.ts's FLIGHT_MS) and how long she reads it (READ_MS). */
const FLIGHT = 720;
const READ = 480;
/** How long a thread grows out (threads.ts OUT_MS) and runs back (BACK_MS). */
const OUT = 640;
const BACK = 640;
const FOCUS = { regions: [{ x: 12.5, y: 146.5, width: 324.5, height: 27.5, kind: "read" }] };

async function tell(page: Page, text: string): Promise<void> {
  await page.locator("#composer-input").focus();
  await page.keyboard.type(text);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
}

/** The threads in the store, as what draws them reads them. */
const threads = (page: Page) =>
  page.evaluate(() =>
    window.__shell.desk.store
      .get()
      .erisThreads.map(({ place, colour, phase, level, calls, windows, gist, focus }) => ({
        place,
        colour,
        phase,
        level,
        calls,
        windows,
        ...(gist ? { gist } : {}),
        ...(focus ? { focus } : {}),
      })),
  );

/** Let the brain's next held step go. */
const go = (page: Page) =>
  page.evaluate(() => (window as unknown as { __next?: () => void }).__next?.());

/**
 * Her brain makes the calls `script` lists to the calendar, one held step at a time: each `tool`
 * and each `tool-result` waits for `go`, and the turn ends as the script's last entry says.
 */
async function brainOf(page: Page, script: unknown[], end: { text: string; reason?: string }) {
  await page.evaluate(
    ([script, end]) => {
      const { bridge } = window.__shell;
      const hold = window as unknown as { __next?: () => void };
      bridge.brain.say = async (_text, onStep) => {
        for (const s of script as Parameters<NonNullable<typeof onStep>>[0][]) {
          await new Promise<void>((next) => {
            hold.__next = next;
          });
          onStep?.(s);
        }
        return end as Awaited<ReturnType<typeof bridge.brain.say>>;
      };
    },
    [script, end] as const,
  );
}

async function calendarInFront(page: Page): Promise<void> {
  await page.evaluate(() => window.__shell.desk.runtime.commands.run("desk.shell.open-calendar"));
  await step(page, 16);
  await expect(page.locator('.surface[data-surface="calendar"]')).toBeVisible();
}

const call = (callId: string) => ({ callId, command: "calendar.read", provider: "calendar" });

test.beforeEach(async ({ page }) => {
  await openShell(page);
  await step(page, 16);
  await calendarInFront(page);
});

test("one gold thread to the app's window grows out, fades once done with, and runs back at the end", async ({
  page,
}) => {
  await brainOf(
    page,
    [
      { kind: "tool", ...call("c1"), title: "Read the week" },
      { kind: "tool-result", ...call("c1"), ok: true, focus: FOCUS, gist: "3 events" },
      { kind: "tool", ...call("c2"), title: "Read tomorrow" },
      { kind: "tool-result", ...call("c2"), ok: true },
    ],
    { text: "Three events this week." },
  );
  await tell(page, "what is on my calendar");
  await step(page, 16);
  expect(await threads(page)).toEqual([]);

  // Her brain calls the app at once, but the line is still on its way into her: the thread waits.
  await go(page);
  await step(page, 16);
  expect(await threads(page)).toEqual([]);
  await step(page, FLIGHT + 32);
  expect(await threads(page), "she is reading it").toEqual([]);
  await step(page, READ + 32);
  const mine = { place: "app:calendar", colour: "gold", windows: ["calendar"] };
  expect(await threads(page)).toEqual([{ ...mine, phase: "out", level: 1, calls: 1 }]);
  await step(page, OUT + 32);
  expect(await threads(page)).toEqual([{ ...mine, phase: "on", level: 1, calls: 1 }]);
  // Its title bar says what is being done there, in the desk's language: quietly, as it is the
  // window in use.
  const tag = page.locator('.surface[data-surface="calendar"] .eris-window-tag');
  await expect(tag).toBeVisible();
  await expect(tag).toHaveText("Eris · 조용히 작업 중");

  // The app answered: done with for now, faint, with where the answer lies and its line.
  await go(page);
  await step(page, 16);
  expect(await threads(page)).toEqual([
    { ...mine, phase: "faded", level: 0.4, calls: 1, gist: "3 events", focus: FOCUS },
  ]);
  // Done with for now: the tag goes, and a tick in the window's margin marks where she read.
  await expect(tag).toHaveCount(0);
  await step(page, 16);
  await expect(page.locator("canvas.eris-threads")).toHaveAttribute("data-ticks", "1");

  // Another call to the same app: the same thread, on again.
  await go(page);
  await step(page, 16);
  expect(await threads(page)).toMatchObject([{ ...mine, phase: "on", calls: 2 }]);

  // The task is done: the thread runs back into her and goes.
  await go(page);
  await step(page, 32);
  expect(await threads(page)).toMatchObject([{ ...mine, phase: "back", level: 0 }]);
  await step(page, BACK + 32);
  expect(await threads(page)).toEqual([]);
});

test("a place that failed is cut, red, and stays so while the failed task is told", async ({
  page,
}) => {
  await brainOf(
    page,
    [
      { kind: "tool", ...call("c1"), title: "Read the week" },
      { kind: "tool-result", ...call("c1"), ok: false, message: "The calendar is locked" },
    ],
    { text: "I could not read the calendar.", reason: "failed" },
  );
  await tell(page, "what is on my calendar");
  await step(page, 16);
  await go(page);
  await step(page, FLIGHT + 32);
  await step(page, READ + 32);
  await step(page, OUT + 32);
  await go(page);
  await step(page, 32);
  expect(await threads(page)).toEqual([
    {
      place: "app:calendar",
      colour: "red",
      phase: "cut",
      level: 1,
      calls: 1,
      windows: ["calendar"],
    },
  ]);
});

test("calm, the thread stands still; pointing at its task lights it, and a press on it opens the panel there (ADR 0767)", async ({
  page,
}) => {
  await page.evaluate(() =>
    window.__shell.desk.runtime.settings.set("desk.eris.threads.intensity", "calm"),
  );
  await brainOf(
    page,
    [
      { kind: "tool", ...call("c1"), title: "Read the week" },
      { kind: "tool-result", ...call("c1"), ok: true, focus: FOCUS, gist: "3 events" },
    ],
    { text: "Three events this week." },
  );
  await tell(page, "what is on my calendar");
  await step(page, 16);
  await go(page);
  await step(page, FLIGHT + 32);
  await step(page, 32);
  // Calm: she does not stop to read, and the thread is there at once, nothing growing out.
  const mine = { place: "app:calendar", colour: "gold", windows: ["calendar"] };
  expect(await threads(page)).toEqual([{ ...mine, phase: "on", level: 1, calls: 1 }]);
  const canvas = page.locator("canvas.eris-threads");
  await expect(canvas).toHaveAttribute("data-intensity", "calm");
  await expect(canvas).toHaveAttribute("data-ways", /app:calendar>\d+,\d+:on/);

  // Pointing at the task in the panel lights its thread.
  await page.evaluate(() => window.__shell.desk.store.set({ taskPanel: true }));
  await step(page, 400);
  await page.locator(".task-panel .task-row .task-head").first().hover();
  await step(page, 16);
  await expect(canvas).toHaveAttribute("data-lit", /app:calendar/);
  await page.mouse.move(5, 890);
  await page.evaluate(() => window.__shell.desk.store.set({ taskPanel: false }));
  await step(page, 400);
  await expect(canvas).toHaveAttribute("data-lit", "");

  // A press on the thread over the open desk opens the panel at that step, marked.
  const spot = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLElement>("canvas.eris-threads");
    const host = canvas?.parentElement;
    const body = document.querySelector(".eris-body")?.getBoundingClientRect();
    const end = canvas?.dataset.ways?.match(/>(\d+),(\d+):/);
    if (!host || !body || !end) return null;
    const box = host.getBoundingClientRect();
    const from = { x: body.x + body.width / 2, y: body.y + body.height / 2 };
    const to = { x: box.left + Number(end[1]), y: box.top + Number(end[2]) };
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const n = Math.hypot(dx, dy);
    for (const t of [0.5, 0.4, 0.6, 0.3, 0.7]) {
      for (let off = 0; off <= 80; off += 3) {
        for (const side of [1, -1]) {
          const x = from.x + dx * t + (-dy / n) * off * side;
          const y = from.y + dy * t + (dx / n) * off * side;
          // Open desk only: not under what she said or anything else over the desk.
          if (document.elementFromPoint(x, y) !== host) continue;
          host.dispatchEvent(new MouseEvent("pointermove", { clientX: x, clientY: y }));
          if (host.classList.contains("is-over-thread")) return { x, y };
        }
      }
    }
    return null;
  });
  expect(spot, "a point on the thread over the open desk").not.toBeNull();
  await page.mouse.click(spot?.x ?? 0, spot?.y ?? 0);
  await step(page, 400);
  await expect(page.locator(".task-panel")).toBeVisible();
  await expect(page.locator('.task-panel [data-row="app:calendar"][data-picked]')).toBeVisible();

  // Off: nothing is drawn round the windows, and the title bar still says she is at work.
  await page.evaluate(() =>
    window.__shell.desk.runtime.settings.set("desk.eris.threads.intensity", "off"),
  );
  await step(page, 32);
  await expect(canvas).toHaveAttribute("data-ways", "");
  await expect(page.locator('.surface[data-surface="calendar"] .eris-window-tag')).toBeVisible();
});

test("a line's chip that reaches over a window stays hidden frame after frame, not blinking", async ({
  page,
}) => {
  const line = "3 events this week, the first on Monday at nine in the morning";
  await brainOf(
    page,
    [
      { kind: "tool", ...call("c1"), title: "Read the week" },
      { kind: "tool-result", ...call("c1"), ok: true, focus: FOCUS, gist: line },
      { kind: "tool", ...call("c2"), title: "Read tomorrow" },
    ],
    { text: "Three events this week." },
  );
  await tell(page, "what is on my calendar");
  await step(page, 16);
  // The calendar just right of where her threads start (errand-targets.ts erisAt): the way is
  // short, so at its last fifth the long line's chip reaches over the window's edge, though the
  // point it stands above does not.
  await page.evaluate(() => {
    const host = document.querySelector("canvas.eris-threads")?.parentElement;
    const box = (
      host?.querySelector(".eris-body") ?? host?.querySelector(".eris")
    )?.getBoundingClientRect();
    if (!box) throw new Error("no Eris");
    const [x, y] = [box.x + box.width / 2 + 140, box.y + box.height / 2 - 60];
    window.__shell.wm.place("calendar", { x: Math.round(x), y: Math.round(y), w: 300, h: 240 });
  });
  await step(page, 16);
  await go(page);
  await step(page, FLIGHT + 32);
  await step(page, READ + 32);
  await step(page, OUT + 32);
  await go(page);
  // The line rides back from the window (thread-chips.ts RIDE_MS) and stands.
  await step(page, 720 + 64);
  const chip = page.locator(".eris-thread-chip");
  await expect(chip).toHaveText(line);
  // A hidden chip is laid out as nothing (display: none): measured so, it showed the next frame.
  const seen = await page.evaluate(() => {
    const chip = () => document.querySelector<HTMLElement>(".eris-thread-chip");
    const hidden: boolean[] = [];
    for (let frame = 0; frame < 6; frame++) {
      window.__shell.step(16);
      hidden.push(chip()?.hidden === true);
    }
    // Where it stands, a copy of it shown in its place lies over the calendar.
    const copy = chip()?.cloneNode(true) as HTMLElement | undefined;
    if (!copy) return { hidden, over: false };
    copy.hidden = false;
    chip()?.after(copy);
    const a = copy.getBoundingClientRect();
    copy.remove();
    const b = document.querySelector('.surface[data-surface="calendar"]')?.getBoundingClientRect();
    const over =
      !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    return { hidden, over };
  });
  expect(seen.over, "the chip reaches over the calendar").toBe(true);
  expect(seen.hidden).toEqual([true, true, true, true, true, true]);
});

test("no line chip while the screen is shared, and it comes back once sharing ends (ADR 0632)", async ({
  page,
}) => {
  // The calendar low and to the right, so the line's chip stands over open desk on the way.
  await page.evaluate(() =>
    window.__shell.wm.place("calendar", { x: 1040, y: 600, w: 300, h: 240 }),
  );
  await step(page, 16);
  await brainOf(
    page,
    [
      { kind: "tool", ...call("c1"), title: "Read the week" },
      { kind: "tool-result", ...call("c1"), ok: true, focus: FOCUS, gist: "3 events" },
      { kind: "tool", ...call("c2"), title: "Read tomorrow" },
    ],
    { text: "Three events this week." },
  );
  await tell(page, "what is on my calendar");
  await step(page, 16);
  await go(page);
  await step(page, FLIGHT + 32);
  await step(page, READ + 32);
  await step(page, OUT + 32);
  await go(page);
  // The line rides back from the window (thread-chips.ts RIDE_MS) and stands over open desk.
  await step(page, 720 + 64);
  const chip = page.locator(".eris-thread-chip");
  await expect(chip).toHaveText("3 events");
  await expect(chip).toBeVisible();

  const share = (hud: boolean) =>
    page.evaluate((hud) => {
      const state = {
        active: hud ? [] : ["sharing" as const],
        unknown: [],
        voice: hud,
        hud,
        listen: true,
        since: "2026-12-17T00:00:00Z",
      };
      window.__shell.stub.emit({ event: "attention.changed", data: { state } });
    }, hud);
  await share(false);
  await step(page, 32);
  await expect(chip).toHaveCount(0);
  await share(true);
  // It rides back from the window again, hidden while it lies over it, and stands over open desk.
  await step(page, 720 + 64);
  await expect(chip).toHaveText("3 events");
  await expect(chip).toBeVisible();
});

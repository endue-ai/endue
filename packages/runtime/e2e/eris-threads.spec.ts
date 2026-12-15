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

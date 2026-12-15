import { expect, type Page, test } from "@playwright/test";
import { DESK, openShell, step } from "./shell-helpers";

// The baton between agents on the real desk (JN-03, ADR 0766): when work moves from one agent to
// the next, its chip rides back into Eris on the first agent's thread, stays with her, amber,
// while the person's yes is awaited, then rides out on the next agent's thread and goes after a
// moment. The tasks and their handed work are put in the store, as delegation keeps them.
test.use({ viewport: DESK });

/** How long the first thread runs back (threads.ts BACK_MS) and the baton rides out and stays
 * (thread-baton.ts RELAY_MS, STAY_MS). */
const BACK = 640;
const RELAY = 1200;
const STAY = 2400;
const BATON = "From Codex (task b1-1):\n- Done: tests pass\n- Files it changed: a.ts, b.ts";

/** For a person to see the flow: ERIS_SHOTS=<dir> keeps a picture of each moment. */
const shot = async (page: Page, name: string) => {
  const dir = process.env.ERIS_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/baton-${name}.png` });
};

/**
 * Task 1 handed work to two of the morning desk's endue agents on the bar, the second after the
 * first, standing as `first` and `next`; each agent's thread ends on its face (ADR 0766).
 */
async function handed(page: Page, first: string, next: Record<string, unknown>): Promise<void> {
  await page.evaluate(
    ([first, next]) => {
      const [one, two] = ["ag_01JBZ8Q4MR0000000000000001", "ag_01JBZ8Q4MR0000000000000002"];
      const row = (id: string, agent: string, name: string, more: object) => ({
        id,
        batch: "b1",
        source: "endue",
        agent,
        name,
        task: "Fix the tests",
        text: first === "done" && id === "b1-1" ? "Done: tests pass" : "",
        ...more,
      });
      const { store } = window.__shell.desk;
      const task = {
        key: 1,
        n: 1,
        line: "fix the tests",
        spoken: false,
        state: "running",
        startedAt: 0,
        calls: 1,
        steps: [],
        batches: ["b1"],
      };
      store.set({
        erisTasks: [task],
        helpers: [
          row("b1-2", two, "Claude Code", { after: [1], ...next }),
          row("b1-1", one, "Codex", { state: first }),
        ],
      } as never);
    },
    [first, next] as const,
  );
}

const chips = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".eris-thread-chip[data-baton]")].map((c) => [
      c.dataset.thread,
      c.dataset.baton,
      c.dataset.colour,
      c.textContent,
    ]),
  );

test("a baton rides back into her, waits amber for the person's yes, then rides out to the next agent", async ({
  page,
}) => {
  await openShell(page);
  await handed(page, "running", { state: "queued", waiting: "turn" });
  await step(page, 700);
  expect(await chips(page)).toEqual([]);
  await shot(page, "0-working");

  // The first agent is done; the baton waits for the person's yes.
  await handed(page, "done", { state: "queued", waiting: "baton", baton: BATON });
  await step(page, 120);
  expect(await chips(page)).toEqual([
    ["1:handed:b1-2", "held", "amber", "바통 · Codex · 파일 2개"],
    ["1:handed:b1-1", "back", "gold", "바통 · Codex · 파일 2개"],
  ]);
  await shot(page, "1-back");
  await step(page, BACK);
  expect(await chips(page)).toEqual([
    ["1:handed:b1-2", "held", "amber", "바통 · Codex · 파일 2개"],
  ]);
  await shot(page, "2-held");

  // The person says yes: it rides out to the next agent, stays a moment, and goes.
  await handed(page, "done", { state: "running", baton: BATON });
  await step(page, RELAY / 2);
  expect(await chips(page)).toEqual([["1:handed:b1-2", "out", "gold", "바통 · Codex · 파일 2개"]]);
  await shot(page, "3-out");
  await step(page, RELAY / 2 + 100);
  await shot(page, "4-there");
  await step(page, STAY);
  expect(await chips(page)).toEqual([]);
});

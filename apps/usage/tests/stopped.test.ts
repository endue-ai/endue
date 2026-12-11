// @vitest-environment jsdom
// A run its limit stopped (#864 marks it) says so in Usage, with when the limit resets and a mark
// the person sets to be told when it has. Nothing starts the run again.
import { afterEach, expect, it, vi } from "vitest";
import { at, vector } from "./fixtures";
import { $, $$, mount, pass } from "./harness";

afterEach(() => vi.useRealTimers());

const iso = (ms: number) => new Date(ms).toISOString();
/** The vector's run that its limit stopped, resetting at 18:00 on the computer's clock. */
const limited = {
  ...vector("agents-run-limit").data.run,
  limit: { window: "primary", resetsAt: iso(at(18)) },
};
const done = vector("agents-runs-result").runs[0];
const failed = { ...done, runId: "run-9", state: "failed", error: "codex exited 1" };

it("a run stopped by its limit says why and when it resets, and nothing is rerun", async () => {
  const usage = await mount({ now: at(10), runs: [limited, done, failed] });
  // Only the run its limit stopped is listed.
  expect($("#stopped").hidden).toBe(false);
  const rows = $$("#stopped li");
  expect(rows.map((row) => row.dataset.run)).toEqual(["run-4"]);
  expect($("#stopped .desk-list-title").textContent).toBe("CXReview the open changes");
  expect($("#stopped .desk-list-desc").textContent).toBe("Stopped by its limit; resets at 18:00");

  // The person asks to be told: the mark is kept, and nothing is told before the reset.
  const remind = $<HTMLButtonElement>('#stopped [data-act="remind"]');
  expect(remind.textContent).toBe("Tell me when it resets");
  expect(remind.getAttribute("aria-pressed")).toBe("false");
  remind.click();
  await pass();
  expect(usage.store.get("notices")).toMatchObject({
    reminders: { "run-4": { agent: "codex", window: "primary", resetsAt: iso(at(18)) } },
  });
  const pressed = $<HTMLButtonElement>('#stopped [data-act="remind"]');
  expect(pressed.getAttribute("aria-pressed")).toBe("true");
  expect(pressed.textContent).toBe("You will be told when it resets");

  vi.setSystemTime(at(17, 59));
  usage.emit();
  await pass();
  expect(usage.notices).toEqual([]);

  // The first change at or after the reset tells it, once.
  vi.setSystemTime(at(18, 5));
  usage.emit();
  await pass();
  expect(usage.notices).toEqual([
    {
      title: "The limit that stopped a Codex run has reset",
      body: "You asked to be told. Nothing was started again.",
      level: "info",
      at: at(18, 5),
    },
  ]);
  expect(usage.store.get("notices")).toMatchObject({ reminders: {} });
  usage.emit("usage");
  await pass();
  expect(usage.notices).toHaveLength(1);
  expect($("#stopped .desk-list-desc").textContent).toBe(
    "Stopped by its limit, which has reset since",
  );
  expect($$('#stopped [data-act="remind"]')).toEqual([]);

  // Nothing was started, asked or sent to a program.
  const ids = usage.calls.map((call) => call.id);
  expect(ids).not.toContain("desk.agents.ask");
  expect(ids).not.toContain("desk.agents.dispatch");
  expect(
    ids.filter((id) => !id.startsWith("desk.agents.") && !id.startsWith("desk.windows.")),
  ).toEqual([]);
});

it("a reminder taken back is not told, and with no stopped run there is no list", async () => {
  const usage = await mount({ now: at(10), runs: [limited] });
  $<HTMLButtonElement>('#stopped [data-act="remind"]').click();
  await pass();
  $<HTMLButtonElement>('#stopped [data-act="remind"]').click();
  await pass();
  expect(usage.store.get("notices")).toMatchObject({ reminders: {} });
  vi.setSystemTime(at(18, 5));
  usage.emit();
  await pass();
  expect(usage.notices).toEqual([]);

  await mount({ now: at(10), runs: [done, failed] });
  expect($("#stopped").hidden).toBe(true);
});

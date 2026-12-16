import { describe, expect, it } from "vitest";
import type { Helper } from "../eris/delegation";
import type { ErisTask } from "../eris/tasks";
import type { Row } from "../eris/turn-model";
import {
  clockOf,
  groupOf,
  handedOf,
  metaOf,
  STARTING_MS,
  sessionLine,
  sessionWhen,
  standingOf,
  stepSentence,
  summaryOf,
  type Tr,
  timeOf,
} from "./task-detail";

const tr: Tr = (key, vars) => (vars ? `${key} ${JSON.stringify(vars)}` : key);

const task = (more: Partial<ErisTask> = {}): ErisTask => ({
  key: 1,
  n: 1,
  line: "Plan tomorrow",
  spoken: true,
  state: "running",
  startedAt: 0,
  calls: 0,
  ...more,
});
const row = (more: Partial<Row>): Row => ({
  key: "app:example.calendar",
  kind: "app",
  name: "Calendar",
  state: "done",
  calls: 1,
  ...more,
});
const helper = (id: string, state: Helper["state"], batch = "b1"): Helper =>
  ({ id, batch, name: id, task: "Run the tests", state, text: "", source: "local" }) as Helper;

describe("what the task panel says of a task (ADR 0758)", () => {
  it("says what a running task does now, from her plan first", () => {
    const at = row({ name: "Reminders", title: "List reminders", state: "working" });
    expect(summaryOf("en", tr, task(), [], 1000)).toEqual({ text: "taskStarting", working: true });
    expect(summaryOf("en", tr, task(), [], STARTING_MS).text).toBe("taskThinking");
    expect(summaryOf("en", tr, task({ steps: [at], calls: 1 }), [], 0).text).toBe(
      "Reminders · List reminders",
    );
    const planned = task({ steps: [at], plan: { total: 4, done: 1, step: "checking reminders" } });
    expect(summaryOf("en", tr, planned, [], 0)).toEqual({
      text: "1 of 4 · 25% · checking reminders",
      working: true,
    });
    expect(summaryOf("en", tr, task({ answering: true, calls: 2 }), [], 0).text).toBe(
      "taskAnswering",
    );
  });

  it("says what a waiting task waits for, and why a failed one failed", () => {
    const needs = row({ name: "Mail", title: "Send mail", state: "needs" });
    expect(summaryOf("en", tr, task({ state: "waiting", steps: [needs] }), [], 0)).toEqual({
      text: 'taskNeeds {"what":"Mail · Send mail"}',
      tone: "warning",
    });
    const failed = row({ state: "failed", title: "Move mail", message: "Not signed in" });
    const said = summaryOf("en", tr, task({ state: "failed", steps: [failed] }), [], 0);
    expect(said.tone).toBe("danger");
    expect(said.text).toContain("Not signed in");
    expect(summaryOf("en", tr, task({ state: "done", answer: "All set." }), [], 0).text).toBe(
      "All set.",
    );
  });

  it("follows the work a task handed off, after its turn ended too", () => {
    const helpers = [
      helper("Codex", "running"),
      helper("Claude", "done"),
      helper("x", "running", "b2"),
    ];
    const t = task({ state: "done", batches: ["b1"], answer: "Handed it off." });
    expect(handedOf(t, helpers).map((h) => h.id)).toEqual(["Codex", "Claude"]);
    expect(standingOf(t, handedOf(t, helpers))).toMatchObject({ done: 1, total: 2, percent: 50 });
    expect(summaryOf("en", tr, t, handedOf(t, helpers), 0).working).toBe(true);
    expect(groupOf(t, helpers)).toBe("handed");
    expect(groupOf(t, [helper("Codex", "done")])).toBe("ended");
    expect(groupOf(task({ state: "waiting" }), [])).toBe("waiting");
  });

  it("says first which handed work waits for the person's yes (JN-04)", () => {
    const waits = { ...helper("Codex", "queued"), waiting: "approval" } as Helper;
    const t = task({ state: "done", batches: ["b1"] });
    expect(summaryOf("en", tr, t, [helper("Claude", "running"), waits], 0)).toEqual({
      text: "Codex · Waiting for your approval to change files",
      tone: "warning",
    });
  });

  it("lists a task with what waits for the person when its handed work does (ADR 0769)", () => {
    const yes = { ...helper("Codex", "queued"), waiting: "baton" } as Helper;
    const turn = { ...helper("Claude", "queued"), waiting: "turn" } as Helper;
    const open = task({ batches: ["b1"] });
    expect(groupOf(open, [yes])).toBe("waiting");
    expect(groupOf(open, [turn])).toBe("running");
    // After her turn ended too, and an agent that waits for an answer in its conversation.
    const ended = task({ state: "done", batches: ["b1"], endedAt: 9000 });
    expect(groupOf(ended, [yes])).toBe("waiting");
    const asks = helper("Reviewer", "needs_input");
    expect(groupOf(ended, [asks])).toBe("waiting");
    expect(summaryOf("en", tr, ended, [asks], 0).tone).toBe("warning");
    expect(groupOf(ended, [turn])).toBe("handed");
  });

  it("counts a task's time by where it is listed, with the word under it (ADR 0769)", () => {
    const open = task({ startedAt: 1000 });
    expect(timeOf(open, "running", 61_000)).toEqual({ ms: 60_000, word: "taskWorkingFor" });
    expect(timeOf(open, "waiting", 61_000)).toEqual({ ms: 60_000, word: "taskWaitingFor" });
    const ended = task({ state: "done", startedAt: 1000, endedAt: 8000 });
    expect(timeOf(ended, "ended", 61_000)).toEqual({ ms: 7000, word: "taskTook" });
    expect(timeOf(ended, "handed", 61_000)).toEqual({ ms: 53_000, word: "taskHandedFor" });
    expect(timeOf(ended, "waiting", 61_000)).toEqual({ ms: 53_000, word: "taskWaitingFor" });
    expect(clockOf("ko", new Date(2026, 11, 16, 9, 5).getTime())).toBe("09:05");
    expect(clockOf("en", new Date(2026, 11, 16, 15, 9).getTime())).toBe("15:09");
  });

  it("words each place it went as her card does, and how it was asked", () => {
    expect(stepSentence("en", row({ title: "List events", calls: 2, took: 1250 }))).toBe(
      "List events · 2 times · 1.3 s",
    );
    expect(metaOf(tr, task({ calls: 3 }))).toBe('taskSpoken · taskCalls {"n":3}');
    expect(metaOf(tr, task({ spoken: false }))).toBe("taskTyped");
  });
});

describe("the session a handed task continues (ADR 0763)", () => {
  const now = new Date(2026, 11, 15, 10, 0).getTime();
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 40).getTime();

  it("says when it was last active: a time today, yesterday, else a date", () => {
    expect(sessionWhen("en", tr, at(15, 8), now)).toBe("8:40 AM");
    expect(sessionWhen("en", tr, at(14, 22), now)).toBe('taskWhenYesterday {"time":"10:40 PM"}');
    expect(sessionWhen("en", tr, at(12, 22), now)).toBe("Dec 12 10:40 PM");
  });

  it("is said only for a task given a session, plainly when its time is unknown", () => {
    expect(sessionLine("en", tr, {}, now)).toBeUndefined();
    expect(sessionLine("en", tr, { session: "s" }, now)).toEqual({ text: "taskSessionPlain" });
    expect(
      sessionLine(
        "en",
        tr,
        { session: "s", sessionAt: new Date(at(15, 8)).toISOString(), sessionTitle: "Export" },
        now,
      ),
    ).toEqual({ text: 'taskSession {"when":"8:40 AM"}', title: "Export" });
  });
});

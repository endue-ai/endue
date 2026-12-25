// The threads of Eris's work (ADR 0760): one per place each task goes to and per piece of handed
// work, in the ADR's colours, at most six, growing out, fading, cut, and running back or pulled
// when the task ends.
import { describe, expect, it } from "vitest";
import type { Helper } from "./delegation";
import type { ErisTask } from "./tasks";
import {
  BACK_MS,
  Conductor,
  CUT_MS,
  DONE_LEVEL,
  liveThreads,
  MAX_THREADS,
  OUT_MS,
  PULL_MS,
} from "./threads";
import type { Row } from "./turn-model";

const row = (key: string, state: Row["state"], more: Partial<Row> = {}): Row => {
  const [kind, id = ""] = key.split(":") as [Row["kind"], string];
  return { key, kind, name: id, state, calls: 1, ...more };
};

const task = (key: number, steps: Row[], more: Partial<ErisTask> = {}): ErisTask => ({
  key,
  n: key,
  line: `task ${key}`,
  spoken: false,
  state: "running",
  startedAt: 0,
  calls: steps.length,
  steps,
  ...more,
});

const helper = (
  id: string,
  batch: string,
  state: Helper["state"],
  more: Partial<Helper> = {},
): Helper => ({
  id,
  batch,
  source: "local",
  agent: "codex",
  name: "Codex",
  task: "Run the tests",
  state,
  text: "",
  ...more,
});

const look = (threads: { id: string; colour: string; phase: string; level: number }[]) =>
  threads.map((t) => [t.id, t.colour, t.phase, t.level]);

describe("which threads a task has", () => {
  it("a place she is at is gold, an agent she asks is blue, and the app it goes to is named", () => {
    const t = task(1, [
      row("app:endue.mail", "working"),
      row("agent:claude", "working", { agent: "claude" }),
      row("endue:hacker", "working", { agent: "hacker" }),
    ]);
    const [mail, local, endue] = liveThreads([t], []);
    expect([mail?.colour, local?.colour, endue?.colour]).toEqual(["gold", "blue", "blue"]);
    expect(mail).toMatchObject({ provider: "endue.mail", lead: true, level: 1 });
    expect(local?.view).toBe("local:claude");
    expect(endue?.view).toBe("endue-agent:hacker");
  });

  it("an app outside the desk names it, and its window, and has no app of the desk's (ADR 0790)", () => {
    const t = task(1, [
      row("app:os:com.apple.mail", "working", { name: "Mail", os: "com.apple.mail" }),
      row("app:os:#31", "working", { name: "Computer", os: "", osWindow: 31 }),
    ]);
    const [mail, window] = liveThreads([t], []);
    expect(mail).toMatchObject({ os: "com.apple.mail", name: "Mail", colour: "gold" });
    expect(mail?.provider).toBeUndefined();
    expect(window).toMatchObject({ osWindow: 31 });
    expect(window?.os).toBeUndefined();
  });

  it("a place done with fades, one waiting for the person is amber, one that failed is red", () => {
    const t = task(1, [
      row("app:endue.calendar", "done"),
      row("app:endue.mail", "needs"),
      row("app:endue.sheets", "failed"),
      row("app:endue.docs", "waiting", { calls: 0 }),
    ]);
    expect(look(liveThreads([t], []))).toEqual([
      ["1:app:endue.calendar", "gold", "faded", DONE_LEVEL],
      ["1:app:endue.mail", "amber", "waiting", 1],
      ["1:app:endue.sheets", "red", "cut", 1],
    ]);
  });

  it("only the newest task she runs is hers in gold; the others are grey, but amber still shows", () => {
    const older = task(1, [row("app:endue.mail", "working"), row("app:endue.notes", "needs")]);
    const newer = task(2, [row("app:endue.sheets", "working")]);
    expect(look(liveThreads([older, newer], []))).toEqual([
      ["1:app:endue.mail", "grey", "on", DONE_LEVEL],
      ["1:app:endue.notes", "amber", "waiting", 1],
      ["2:app:endue.sheets", "gold", "on", 1],
    ]);
  });

  it("work a task handed on is blue while it runs, amber while it asks, after the task ended too", () => {
    const t = task(1, [], { state: "done", batches: ["b1"] });
    const helpers = [
      helper("b1-1", "b1", "running"),
      helper("b1-2", "b1", "needs_input"),
      helper("b1-3", "b1", "done"),
      helper("b2-1", "b2", "running"),
    ];
    const threads = liveThreads([t], helpers);
    expect(look(threads)).toEqual([
      ["1:handed:b1-1", "blue", "on", 1],
      ["1:handed:b1-2", "amber", "waiting", 1],
    ]);
    expect(threads[0]).toMatchObject({ kind: "handed", name: "Codex", view: "local:codex" });
  });

  it("handed work waiting its turn is faint grey; waiting for a baton's yes or an approval, amber", () => {
    const t = task(1, [], { batches: ["b1"] });
    const helpers = [
      helper("b1-1", "b1", "queued", { waiting: "turn" }),
      helper("b1-2", "b1", "queued", { waiting: "baton" }),
      helper("b1-3", "b1", "queued", { waiting: "approval" }),
      helper("b1-4", "b1", "queued"),
    ];
    expect(look(liveThreads([t], helpers))).toEqual([
      ["1:handed:b1-1", "grey", "faded", DONE_LEVEL],
      ["1:handed:b1-2", "amber", "waiting", 1],
      ["1:handed:b1-3", "amber", "waiting", 1],
      ["1:handed:b1-4", "blue", "on", 1],
    ]);
  });

  it("a thread carries where its place's latest answer lies and its line", () => {
    const focus = { regions: [{ x: 12.5, y: 146.5, width: 324.5, height: 27.5, kind: "read" }] };
    const t = task(1, [row("app:endue.sheets", "done", { focus, gist: "420M · +18%" } as Row)]);
    expect(liveThreads([t], [])[0]).toMatchObject({ focus, gist: "420M · +18%" });
  });
});

describe("how threads go over time", () => {
  it("a thread grows out first, then stays on while she is there, and fades once done", () => {
    const conductor = new Conductor();
    const at = (state: Row["state"], now: number) =>
      conductor.update([task(1, [row("app:endue.mail", state)])], [], now);
    expect(at("working", 0)[0]).toMatchObject({ phase: "out", since: 0, level: 1 });
    expect(conductor.next()).toBe(OUT_MS);
    expect(at("working", OUT_MS - 1)[0]?.phase).toBe("out");
    expect(at("working", OUT_MS)[0]).toMatchObject({ phase: "on", since: OUT_MS });
    expect(conductor.next()).toBeUndefined();
    expect(at("done", 2000)[0]).toMatchObject({ phase: "faded", since: 2000, level: DONE_LEVEL });
    // Another call to the same place: the same thread, on again, a light along it for each call.
    const again = conductor.update(
      [task(1, [row("app:endue.mail", "working", { calls: 2 })])],
      [],
      2500,
    );
    expect(again).toHaveLength(1);
    expect(again[0]).toMatchObject({ phase: "on", since: 2500, calls: 2 });
  });

  it("when the task is done its threads run back into her and then go", () => {
    const conductor = new Conductor();
    const steps = [row("app:endue.mail", "done"), row("app:endue.calendar", "done")];
    conductor.update([task(1, steps)], [], 0);
    const ended = task(1, steps, { state: "done", endedAt: 1000 });
    const back = conductor.update([ended], [], 1000);
    expect(back.map((t) => [t.phase, t.level, t.colour])).toEqual([
      ["back", 0, "gold"],
      ["back", 0, "gold"],
    ]);
    expect(conductor.next()).toBe(1000 + BACK_MS);
    expect(conductor.update([ended], [], 1000 + BACK_MS)).toEqual([]);
    expect(conductor.next()).toBeUndefined();
  });

  it("a stopped task's threads are pulled at once", () => {
    const conductor = new Conductor();
    const steps = [row("app:endue.mail", "working"), row("agent:codex", "working")];
    conductor.update([task(1, steps)], [], 0);
    const stopped = task(1, steps, { state: "stopped", endedAt: 300 });
    expect(conductor.update([stopped], [], 300).map((t) => t.phase)).toEqual(["pulled", "pulled"]);
    expect(conductor.update([stopped], [], 300 + PULL_MS)).toEqual([]);
  });

  it("a failed place stays cut, red, for a while and then goes without running back", () => {
    const conductor = new Conductor();
    const steps = [row("app:endue.sheets", "failed"), row("app:endue.mail", "done")];
    expect(look(conductor.update([task(1, steps)], [], 0))).toEqual([
      ["1:app:endue.sheets", "red", "cut", 1],
      ["1:app:endue.mail", "gold", "faded", DONE_LEVEL],
    ]);
    const failed = task(1, steps, { state: "failed", endedAt: 100 });
    expect(look(conductor.update([failed], [], 100))).toEqual([
      ["1:app:endue.sheets", "red", "cut", 1],
      ["1:app:endue.mail", "gold", "back", 0],
    ]);
    expect(conductor.next()).toBe(100 + BACK_MS);
    expect(look(conductor.update([failed], [], CUT_MS - 1))).toEqual([
      ["1:app:endue.sheets", "red", "cut", 1],
    ]);
    expect(conductor.next()).toBe(CUT_MS);
    expect(conductor.update([failed], [], CUT_MS)).toEqual([]);
    expect(conductor.next()).toBeUndefined();
  });

  it("with reduced motion a thread is there or not: nothing grows out or runs back", () => {
    const conductor = new Conductor();
    const steps = [row("app:endue.mail", "working")];
    expect(conductor.update([task(1, steps)], [], 0, true)[0]?.phase).toBe("on");
    expect(conductor.update([task(1, steps, { state: "done" })], [], 10, true)).toEqual([]);
  });
});

describe("one thread per agent session (JN-05)", () => {
  const S = "5b1c2d3e-0000-4000-8000-000000000001";
  const claude = (id: string, batch: string, state: Helper["state"], more: Partial<Helper> = {}) =>
    helper(id, batch, state, { agent: "claude", name: "Claude Code", ...more });

  it("a follow-up in the same session lights the same thread again and never runs it back", () => {
    const conductor = new Conductor();
    const first = task(1, [], { state: "done", batches: ["b1"] });
    // The turn that added the line has the follow-up's batch; the thread stays the first task's.
    const added = task(2, [], { batches: ["b2"] });
    const a = claude("b1-1", "b1", "running", { session: S });
    const [on] = conductor.update([first, added], [a], 0);
    expect(on).toMatchObject({ id: `1:handed:claude:${S}`, calls: 1, helpers: ["b1-1"] });
    const more = { session: S, follows: { task: "b1-1", how: "add" as const } };
    const waits = [claude("b2-1", "b2", "queued", { ...more, waiting: "turn" }), a];
    expect(conductor.update([first, added], waits, OUT_MS)).toHaveLength(1);
    const done = { ...a, state: "done" as const };
    const steps = [
      [claude("b2-1", "b2", "queued", more), done],
      [claude("b2-1", "b2", "running", more), done],
    ];
    const seen = steps.map((rows, i) => conductor.update([first, added], rows, OUT_MS + 100 * i));
    for (const shown of seen) expect(look(shown)).toEqual([[on?.id, "blue", "on", 1]]);
    expect(seen.at(-1)?.[0]).toMatchObject({ calls: 2, helpers: ["b1-1", "b2-1"] });
  });

  it("a first task given no session keeps its name when its run tells one, and work there joins", () => {
    const t = task(1, [], { batches: ["b1", "b2"] });
    const a = claude("b1-1", "b1", "running");
    expect(liveThreads([t], [a])[0]?.id).toBe("1:handed:b1-1");
    const told = { ...a, sessionId: S, state: "done" as const };
    const again = claude("b2-1", "b2", "running", { session: S });
    expect(liveThreads([t], [again, told]).map((x) => [x.id, x.calls])).toEqual([
      ["1:handed:b1-1", 2],
    ]);
  });

  it("tasks with no session, or another agent's, keep a thread each", () => {
    const t = task(1, [], { batches: ["b1", "b2"] });
    const moved = helper("b2-1", "b2", "running", { follows: { task: "b1-2", how: "hand" } });
    const threads = liveThreads(
      [t],
      [moved, claude("b1-2", "b1", "running"), claude("b1-1", "b1", "running")],
    );
    // Newest first, as the store lists them.
    expect(threads.map((x) => x.id)).toEqual(["1:handed:b2-1", "1:handed:b1-2", "1:handed:b1-1"]);
  });

  it("a later task in a session an older task used has a thread of its own", () => {
    const older = task(1, [], { state: "done", batches: ["b1"] });
    const newer = task(2, [], { batches: ["b2"] });
    const rows = [
      claude("b2-1", "b2", "running", { session: S }),
      claude("b1-1", "b1", "running", { session: S }),
    ];
    expect(liveThreads([older, newer], rows).map((x) => [x.id, x.lead])).toEqual([
      [`1:handed:claude:${S}`, false],
      [`2:handed:claude:${S}`, true],
    ]);
  });
});

describe("at most six", () => {
  it("what waits for the person shows first, then work under way, the task she speaks for first", () => {
    const conductor = new Conductor();
    const many = (key: number, state: Row["state"], n: number) =>
      Array.from({ length: n }, (_, i) => row(`app:app${key}-${i}`, state));
    const older = task(1, [...many(1, "working", 3), row("app:asks", "needs")]);
    const newer = task(2, [...many(2, "done", 3), ...many(3, "working", 3)]);
    const shown = conductor.update([older, newer], [], 0);
    expect(shown).toHaveLength(MAX_THREADS);
    // In the order each first showed: the newer task's places done with are left out.
    expect(shown.map((t) => t.id)).toEqual([
      "1:app:app1-0",
      "1:app:app1-1",
      "1:app:asks",
      "2:app:app3-0",
      "2:app:app3-1",
      "2:app:app3-2",
    ]);
  });

  it("handed work waiting for the person's yes shows before work under way; its turn, last", () => {
    const conductor = new Conductor();
    const busy = task(1, [], { batches: ["b1"] });
    const helpers = [
      ...Array.from({ length: MAX_THREADS }, (_, i) => helper(`b1-${i}`, "b1", "running")),
      helper("b1-turn", "b1", "queued", { waiting: "turn" }),
      helper("b1-yes", "b1", "queued", { waiting: "approval" }),
    ];
    const shown = conductor.update([busy], helpers, 0).map((t) => t.id);
    expect(shown).toHaveLength(MAX_THREADS);
    expect(shown).toContain("1:handed:b1-yes");
    expect(shown).not.toContain("1:handed:b1-turn");
  });

  it("a turn that comes lights its thread where it lies, with no growing out again", () => {
    const conductor = new Conductor();
    const t = task(1, [], { batches: ["b1"] });
    const waits = helper("b1-1", "b1", "queued", { waiting: "turn" });
    expect(conductor.update([t], [waits], 0)[0]).toMatchObject({ phase: "faded", colour: "grey" });
    const runs = helper("b1-1", "b1", "running");
    expect(conductor.update([t], [runs], 50)[0]).toMatchObject({ phase: "on", colour: "blue" });
  });
});

describe("the baton between agents (JN-03)", () => {
  const t = task(1, [], { batches: ["b1"] });
  const first = (state: Helper["state"]) => helper("b1-1", "b1", state);
  const next = (state: Helper["state"], more: Partial<Helper> = {}) =>
    helper("b1-2", "b1", state, { agent: "claude", name: "Claude", after: [1], ...more });
  const BATON = "From Codex (task b1-1):\n- Done: tests pass\n- Files it changed: a.ts, b.ts";
  const pick = (threads: { id: string; phase: string; colour: string; baton?: string }[]) =>
    threads.map((x) => [x.id, x.phase, x.colour, x.baton]);

  it("rides back into her on the thread it came from, then out on the next agent's", () => {
    const conductor = new Conductor();
    conductor.update([t], [next("queued", { waiting: "turn" }), first("running")], 0);
    const passing = conductor.update([t], [next("running", { baton: BATON }), first("done")], 1000);
    expect(pick(passing)).toEqual([
      ["1:handed:b1-2", "on", "blue", "out"],
      ["1:handed:b1-1", "back", "blue", "back"],
    ]);
    // Once back in her, only the next agent's thread carries it.
    const after = conductor.update([t], [next("running", { baton: BATON }), first("done")], 2000);
    expect(pick(after)).toEqual([["1:handed:b1-2", "on", "blue", "out"]]);
  });

  it("while it waits for the person's yes it stays with her and the next thread is amber", () => {
    const conductor = new Conductor();
    conductor.update([t], [next("queued", { waiting: "turn" }), first("running")], 0);
    const held = next("queued", { waiting: "baton", baton: BATON });
    expect(pick(conductor.update([t], [held, first("done")], 1000))).toEqual([
      ["1:handed:b1-2", "waiting", "amber", "held"],
      ["1:handed:b1-1", "back", "blue", "back"],
    ]);
  });

  it("work handed over in words relays the same way", () => {
    const conductor = new Conductor();
    const over = (state: Helper["state"], more: Partial<Helper> = {}) =>
      next(state, { after: [], follows: { task: "b1-1", how: "hand" }, ...more });
    conductor.update([t], [over("queued", { waiting: "turn" }), first("running")], 0);
    const threads = conductor.update([t], [over("running", { baton: BATON }), first("done")], 1000);
    expect(threads.map((x) => x.baton)).toEqual(["out", "back"]);
  });

  it("an ended thread whose work no one takes on runs back with no baton", () => {
    const conductor = new Conductor();
    conductor.update([t], [first("running")], 0);
    const [back] = conductor.update([t], [first("done")], 1000);
    expect(back).toMatchObject({ phase: "back" });
    expect(back?.baton).toBeUndefined();
  });

  it("with reduced motion nothing rides back: the baton is only on the next agent's thread", () => {
    const conductor = new Conductor();
    conductor.update([t], [next("queued", { waiting: "turn" }), first("running")], 0, true);
    const done = [next("running", { baton: BATON }), first("done")];
    expect(pick(conductor.update([t], done, 1000, true))).toEqual([
      ["1:handed:b1-2", "on", "blue", "out"],
    ]);
  });
});

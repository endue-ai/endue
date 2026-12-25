// What a turn of Eris's did in the folder (ADR 0892), kept from her steps and the core's news of
// programs and files, in whatever order both arrive.
import type { WorkFileChange, WorkRunData } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import type { BrainStep } from "../bridge/types";
import { printed, WorkLog } from "./log";

const call = (callId: string, name = "run", more: Partial<BrainStep> = {}): BrainStep => ({
  kind: "tool",
  callId,
  command: `desk.work.${name}`,
  provider: "desk.work",
  title: "Work folder: Run a command",
  ...more,
});
const answer = (callId: string, name = "run", more: Partial<BrainStep> = {}): BrainStep => ({
  ...call(callId, name),
  kind: "tool-result",
  ok: true,
  ...more,
});
const started = (runId: string, command = "npm test", turnId = "t1"): WorkRunData => ({
  runId,
  kind: "started",
  turnId,
  run: { runId, command, folder: "~/app", startedAt: "2026-12-22T00:00:00Z" },
});

function turn(): WorkLog {
  const log = new WorkLog();
  log.begin();
  log.named("t1");
  return log;
}

describe("her steps", () => {
  it("are her calls on the folder, with what each found", () => {
    const log = turn();
    expect(log.step(call("m1", "x", { command: "endue.mail.latest" }))).toBe(false);
    expect(log.step(call("c1", "read", { title: "작업 폴더: 파일 읽기" }))).toBe(true);
    expect(log.entries()).toMatchObject([{ title: "파일 읽기", state: "working" }]);
    log.step(answer("c1", "read", { gist: " src/app.ts · 1–80 " }));
    expect(log.entries()).toMatchObject([{ state: "done", said: "src/app.ts · 1–80" }]);
  });

  it("answer in any order, and one that failed says why", () => {
    const log = turn();
    log.step(call("c1", "read"));
    log.step(call("c2", "search"));
    log.step(answer("c2", "search", { ok: false, message: "the pattern is no expression" }));
    log.step(answer("c1", "read"));
    expect(log.entries().map((e) => [e.callId, e.state, e.said])).toEqual([
      ["c1", "done", undefined],
      ["c2", "failed", "the pattern is no expression"],
    ]);
    // An answer to a call nobody made changes nothing.
    log.step(answer("c9", "read"));
    expect(log.entries()).toHaveLength(2);
  });

  it("without a title keep the command's own word", () => {
    const log = turn();
    const { title: _, ...untitled } = call("c1", "read");
    log.step(untitled);
    expect(log.entries()[0]?.title).toBe("read");
  });
});

describe("programs", () => {
  it("belong to the call that started them, and go on after it", () => {
    const log = turn();
    log.step(call("c1"));
    log.step(call("c2"));
    // Calls that run something go one at a time; were two open, the newest is the one it starts.
    expect(log.run(started("r2", "npm run dev"))).toBe(true);
    log.run(started("r1"));
    expect(log.entries().map((e) => e.program?.runId)).toEqual(["r1", "r2"]);
    log.step(answer("c2", "run", { gist: "npm run dev …" }));
    log.run({ runId: "r2", kind: "output", text: "ready\n" });
    log.end();
    log.run({ runId: "r2", kind: "output", text: "GET /\n" });
    expect(log.entries()[1]?.program).toMatchObject({
      running: true,
      lines: ["ready", "GET /", ""],
    });
    log.run({ runId: "r2", kind: "ended", stopped: true });
    expect(log.entries()[1]?.program).toMatchObject({ running: false, stopped: true });
    expect(log.entries()[1]?.program?.code).toBeUndefined();
  });

  it("are kept until their call comes, when the core speaks first", () => {
    const log = turn();
    expect(log.run(started("r1"))).toBe(true);
    expect(log.entries()).toEqual([]);
    log.step(call("c1", "read"));
    log.step(call("c2"));
    expect(log.entries().map((e) => e.program?.runId)).toEqual([undefined, "r1"]);
  });

  it("of another turn, or before the turn has its name, are not this log's", () => {
    const log = turn();
    log.step(call("c1"));
    expect(log.run(started("r9", "ls", "t0"))).toBe(false);
    expect(log.run({ runId: "r9", kind: "output", text: "x" })).toBe(false);
    expect(log.entries()[0]?.program).toBeUndefined();
    log.begin();
    log.step(call("c1"));
    expect(log.run(started("r1"))).toBe(false);
  });

  it("say how they ended and what they were kept from", () => {
    const log = turn();
    log.step(call("c1"));
    log.run(started("r1"));
    log.run({ runId: "r1", kind: "ended", code: 1, refused: ["registry.npmjs.org"] });
    expect(log.entries()[0]?.program).toMatchObject({ code: 1, kept: ["registry.npmjs.org"] });
    // The answer comes after the end, and leaves the program as it ended.
    log.step(answer("c1", "run", { gist: "npm test ✗ 1" }));
    expect(log.entries()[0]).toMatchObject({ state: "done", program: { code: 1 } });
  });

  it("print whole lines, half ones and bars, of which the last lines are kept", () => {
    expect(printed([], "a\nb")).toEqual(["a", "b"]);
    expect(printed(["a", "b"], "c\r\nd")).toEqual(["a", "bc", "d"]);
    expect(printed([], "10%\r50%\r100%\n")).toEqual(["100%", ""]);
    expect(printed(["10%"], "\r90%")).toEqual(["90%"]);
    expect(printed([], "")).toEqual([""]);
    const many = printed([], Array.from({ length: 1000 }, (_, n) => `줄 ${n}\n`).join(""));
    expect(many).toHaveLength(200);
    expect(many.slice(-2)).toEqual(["줄 999", ""]);
    expect(printed([], "x".repeat(10_000))[0]).toHaveLength(400);
  });
});

describe("changed files", () => {
  const wrote = (log: WorkLog, ...files: WorkFileChange[]) => log.wrote({ turnId: "t1", files });

  it("are one each, however often they change", () => {
    const log = turn();
    wrote(log, { path: "a.ts", change: "changed", added: 3, removed: 1 });
    wrote(log, { path: "b.ts", change: "added", added: 10 });
    wrote(log, { path: "a.ts", change: "changed", added: 1 });
    wrote(log, { path: "b.ts", change: "changed", removed: 2 });
    expect(log.files()).toEqual([
      { path: "a.ts", change: "changed", added: 4, removed: 1 },
      { path: "b.ts", change: "added", added: 10, removed: 2 },
    ]);
    expect(log.changed()).toBe(2);
  });

  it("made and taken away again never were; one written anew is changed", () => {
    const log = turn();
    wrote(log, { path: "tmp.ts", change: "added", added: 1 });
    wrote(log, { path: "tmp.ts", change: "deleted", removed: 1 });
    wrote(log, { path: "old.ts", change: "deleted", removed: 5 });
    wrote(log, { path: "old.ts", change: "added", added: 5 });
    expect(log.files()).toEqual([{ path: "old.ts", change: "changed", added: 5, removed: 5 }]);
  });

  it("that moved name where they went", () => {
    const log = turn();
    wrote(log, { path: "a.ts", change: "moved", to: "lib/a.ts" });
    wrote(log, { path: "a.ts", change: "deleted" });
    expect(log.files()).toEqual([{ path: "a.ts", change: "deleted", added: 0, removed: 0 }]);
  });

  it("the core did not name are counted", () => {
    const log = turn();
    log.wrote({ turnId: "t1", runId: "r1", files: [{ path: "a", change: "added" }], more: 41 });
    expect([log.files().length, log.changed()]).toEqual([1, 42]);
    expect(log.wrote({ turnId: "t0", files: [{ path: "b", change: "added" }] })).toBe(false);
    expect(log.wrote({ files: [{ path: "b", change: "added" }] })).toBe(false);
    expect(log.changed()).toBe(42);
  });

  it("can be taken back only where an edit of hers changed some", () => {
    const log = turn();
    log.step(call("c1"));
    log.step(answer("c1"));
    wrote(log, { path: "a.ts", change: "changed" });
    expect(log.undoable()).toBe(false);
    log.step(call("c2", "edit"));
    log.step(answer("c2", "edit", { ok: false, message: "the text is not there" }));
    expect(log.undoable()).toBe(false);
    log.step(call("c3", "write"));
    log.step(answer("c3", "write"));
    expect(log.undoable()).toBe(true);
  });
});

it("a new turn starts with nothing of the last one", () => {
  const log = turn();
  log.step(call("c1", "edit"));
  log.step(answer("c1", "edit"));
  log.wrote({ turnId: "t1", files: [{ path: "a", change: "added" }], more: 2 });
  log.end();
  log.undid(true);
  log.begin();
  expect([log.entries(), log.files(), log.changed(), log.over(), log.undone()]).toEqual([
    [],
    [],
    0,
    false,
    false,
  ]);
  expect([log.undoable(), log.turn()]).toEqual([false, undefined]);
});

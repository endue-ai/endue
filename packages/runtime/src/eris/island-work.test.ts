/**
 * What goes on as her island lists it (`island-work.ts`): her running tasks, the newest first, then
 * the work she handed to agents that still goes, each with what is done now in the task panel's
 * words. The odd cases: nothing, what ended or waits, more than fits, a line of many lines, too
 * long or blank, what is done now that says no more than what was asked.
 */
import { describe, expect, test } from "vitest";
import type { Helper } from "./delegation";
import { firstLine, WORK_ROWS, workNow } from "./island-work";
import type { ErisTask } from "./tasks";

const tr = (key: string) => `[${key}]`;
const task = (over: Partial<ErisTask>): ErisTask =>
  ({
    key: 1,
    n: 1,
    line: "Tidy up",
    spoken: false,
    state: "running",
    startedAt: 0,
    calls: 0,
    ...over,
  }) as ErisTask;
const helper = (over: Partial<Helper>): Helper =>
  ({
    id: "h1",
    batch: "b1",
    name: "Codex",
    task: "Say hello",
    state: "running",
    text: "",
    ...over,
  }) as Helper;
type State = Parameters<typeof workNow>[0];
const now = (over: Partial<State>, at = 60_000) =>
  workNow({ lang: "ko", erisTasks: [], helpers: [], localSteps: {}, ...over }, tr as never, at);

describe("what goes on, on her island", () => {
  test("nothing goes on: no row", () => {
    expect(now({})).toEqual({ work: [], more: 0 });
    const erisTasks = ["done", "failed", "stopped", "waiting"].map((state) =>
      task({ state: state as ErisTask["state"] }),
    );
    const helpers = ["done", "failed", "stopped", "interrupted"].map((state) =>
      helper({ state: state as Helper["state"] }),
    );
    expect(now({ erisTasks, helpers })).toEqual({ work: [], more: 0 });
  });

  test("her tasks come first, the newest of them leading, each with what it does now", () => {
    const { work } = now({
      erisTasks: [
        task({ key: 1, line: "3개 에이전트에게 인사남겨줘", calls: 2, now: "Slack" }),
        task({ key: 2, line: "내일 일정 정리해줘" }),
      ],
      helpers: [helper({})],
    });
    expect(work.slice(0, 2)).toEqual([
      { what: "내일 일정 정리해줘", now: "[taskThinking]" },
      { what: "3개 에이전트에게 인사남겨줘", now: "Slack" },
    ]);
    expect(work[2]).toMatchObject({ who: "Codex", what: "Say hello" });
    expect(work[2]?.now).toBeTruthy();
  });

  test("an agent's row says its run's last step", () => {
    const { work } = now({
      lang: "en",
      helpers: [helper({ runId: "r1" })],
      localSteps: { r1: { tool: "Read", detail: "notes.md" } as never },
    });
    expect(work[0]?.now).toContain("notes.md");
  });

  test("lists as many as fit and counts the rest", () => {
    const helpers = Array.from({ length: 40 }, (_, i) => helper({ id: `h${i}`, name: `A${i}` }));
    const { work, more } = now({ erisTasks: [task({})], helpers });
    expect(work).toHaveLength(WORK_ROWS);
    expect(more).toBe(41 - WORK_ROWS);
    expect(now({ helpers: helpers.slice(0, WORK_ROWS) }).more).toBe(0);
  });

  test("says nothing twice", () => {
    const { work } = now({ erisTasks: [task({ line: "Slack", calls: 1, now: "Slack" })] });
    expect(work).toEqual([{ what: "Slack" }]);
  });
});

describe("a row's one line", () => {
  test("is the first that says something, held to a length, letters kept whole", () => {
    expect(firstLine("\n  \n  안녕? \n둘째 줄")).toBe("안녕?");
    expect(firstLine("")).toBe("");
    expect(firstLine(" \n\t")).toBe("");
    expect([...firstLine("가".repeat(500))]).toHaveLength(140);
    expect(firstLine("👋".repeat(141))).toBe(`${"👋".repeat(139)}…`);
    expect(firstLine("a".repeat(140))).toBe("a".repeat(140));
  });
});

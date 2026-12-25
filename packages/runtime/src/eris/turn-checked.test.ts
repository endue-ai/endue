// @vitest-environment jsdom
/**
 * Acceptance tests of #1323 (JV-26) on her card: what she checked before saying the task is done
 * shows under her answer, each part with its state, the latest check of a part winning; the tool
 * makes no row; a turn with a check counts check.done once, and check.gap once when a part was
 * fixed or missing (ADR 0665).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { CHECK_COMMAND } from "./check";
import { mountTurns } from "./turn";
import { mountTurnChecked } from "./turn-checked";

const counted = vi.hoisted(() => [] as string[]);
vi.mock("../metrics/count", () => ({
  timeMetric: vi.fn(),
  countMetric: (_ctx: unknown, name: string) => counted.push(name),
}));

type Watcher = (run: { id: string; args: unknown; caller: string }) => unknown;

function turns(lang: "en" | "ko" = "en") {
  const watchers: Watcher[] = [];
  const ctx = {
    store: new Store(emptyState(lang)),
    ticker: { now: () => 0 },
    bridge: { brain: { stop: vi.fn() }, studio: { open: vi.fn() } },
    eris: { setState: vi.fn() },
    runtime: {
      commands: {
        watchRuns: (w: Watcher) => {
          watchers.push(w);
          return () => undefined;
        },
      },
    },
  } as unknown as ShellCtx;
  const t = mountTurns(ctx);
  document.body.append(t.card.el);
  const check = (parts: unknown[]) => {
    for (const w of watchers) w({ id: CHECK_COMMAND, args: { parts }, caller: "agent:eris" });
  };
  return { t, check };
}

const shown = (root: ParentNode) =>
  [...root.querySelectorAll<HTMLElement>(".turn-checked-part")].map((li) => [
    li.querySelector(".turn-checked-words")?.textContent,
    li.dataset.state,
    li.querySelector(".turn-checked-state")?.textContent,
  ]);

afterEach(() => {
  document.body.replaceChildren();
  counted.length = 0;
});

describe("what she checked, on her card", () => {
  it("shows each part with its state in the person's language, and says what changed", () => {
    const checked = mountTurnChecked(() => "ko");
    expect(checked.el.hidden).toBe(true);
    const said = checked.show([
      { part: "제목 바꾸기", state: "met", evidence: "endue.mail.edit" },
      { part: "첨부하기", state: "missing" },
    ]);
    expect(checked.el.hidden).toBe(false);
    expect(checked.el.querySelector(".turn-checked-title")?.textContent).toBe("확인한 것");
    expect(shown(checked.el)).toEqual([
      ["제목 바꾸기", "met", "됨"],
      ["첨부하기", "missing", "빠짐"],
    ]);
    expect(said).toBe("2개 확인했어요. 1개가 빠졌어요.");
    expect(
      checked.show([
        { part: "제목 바꾸기", state: "met" },
        { part: "첨부하기", state: "missing" },
      ]),
    ).toBe("");
    expect(checked.show([])).toBe("");
    expect(checked.el.hidden).toBe(true);
  });

  it("follows her checks in the turn, makes no row for the tool and counts the gap once", () => {
    const { t, check } = turns();
    const turn = t.begin("add milk to groceries and dry cleaning to my todo list");
    turn.step({
      kind: "tool",
      callId: "c1",
      command: "endue.notes.append",
      provider: "endue.notes",
      title: "Add to a note",
    });
    turn.step({
      kind: "tool",
      callId: "c2",
      command: CHECK_COMMAND,
      provider: "desk",
      title: "Check",
    });
    check([
      { part: "milk in groceries", state: "met" },
      { part: "dry cleaning in todo", state: "missing" },
    ]);
    // The second check is its own call. A task only receives checks tied to its steps.
    turn.step({ kind: "tool", callId: "c3", command: CHECK_COMMAND, provider: "desk" });
    check([
      { part: "milk in groceries", state: "met" },
      { part: "dry cleaning in todo", state: "fixed" },
    ]);
    const card = t.card.el;
    expect(
      [...card.querySelectorAll(".turn-row")].map((r) => (r as HTMLElement).dataset.row),
    ).not.toContain(`command:${CHECK_COMMAND}`);
    expect(card.querySelectorAll(".turn-row")).toHaveLength(1);
    expect(shown(card)).toEqual([
      ["milk in groceries", "met", "done"],
      ["dry cleaning in todo", "fixed", "fixed"],
    ]);
    turn.end({ text: "Both are in. I checked both notes." });
    expect(counted).toEqual(["request.done", "check.done", "check.gap"]);
    // The parts stay with the ended turn; the next turn starts clean.
    expect(shown(card)).toHaveLength(2);
    const next = t.begin("what time is it?");
    expect(card.querySelector<HTMLElement>(".turn-checked")?.hidden).toBe(true);
    next.end({ text: "Three." });
    expect(counted).toEqual(["request.done", "check.done", "check.gap", "request.done"]);
  });

  it("a check with every part met counts done and no gap", () => {
    const { t, check } = turns();
    const turn = t.begin("rename the file");
    check([{ part: "rename", state: "met" }]);
    turn.end({ text: "Renamed. I checked the new name." });
    expect(counted).toEqual(["request.done", "check.done"]);
  });
});

it("does not count an unresolved check as a successful request", () => {
  const { t, check } = turns();
  const turn = t.begin("Prepare a draft");
  turn.step({ kind: "tool", callId: "c1", command: CHECK_COMMAND, provider: "desk" });
  check([{ part: "draft", state: "missing" }]);
  turn.end({ text: "No draft was saved." });
  expect(counted).toEqual(["request.failed", "check.done", "check.gap"]);
  t.dispose();
});

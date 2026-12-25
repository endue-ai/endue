// @vitest-environment jsdom
// A spoken turn tells the brain so (ADR 0881): her answer to a line the person said aloud goes to
// brain.say marked spoken, so the brain answers as speech; the soul text's normaliser (speech-text)
// stays the safety net for what still comes back written. The line goes with the desk the person
// sees, as a typed one does (ADR 0109): without it her brain looks for the windows and for the app
// in front before it does anything.
import type { BrainDesk } from "@endue-ai/bridge";
import { expect, it, vi } from "vitest";
import type { BrainTurnHooks } from "../bridge/types";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import { desk } from "./delegation-desk-test";
import { spokenAnswer } from "./spoken";

/** Her answer to spoken lines on the desk `d`, and the desks they went with. */
function speaking(d: ReturnType<typeof desk>) {
  const seen: (BrainDesk | undefined)[] = [];
  const say = vi.fn(async (_text: string, _step?: unknown, on?: BrainDesk) => {
    seen.push(on);
    return { text: "네" };
  });
  Object.assign(d.ctx.bridge.brain, { say });
  const handle = { hooks: {}, step: vi.fn(), end: vi.fn() };
  const turns = { begin: vi.fn(() => handle) } as unknown as import("./turn").Turns;
  const answer = spokenAnswer(d.ctx, {
    turns,
    said: { began: vi.fn() },
    soul: { stop: vi.fn() },
    errands: { step: vi.fn(), finish: vi.fn(async () => {}) },
  });
  return { answer, seen, end: handle.end };
}

it("asks the brain with the line marked spoken, and its answer hooks kept", async () => {
  const d = desk();
  d.store.set({ lang: "ko" });
  const said: (BrainTurnHooks | undefined)[] = [];
  const say = vi.fn(
    async (_text: string, _step?: unknown, _desk?: unknown, turn?: BrainTurnHooks) => {
      said.push(turn);
      turn?.answer?.("내일은 회의가 두 개");
      return { text: "내일은 회의가 두 개 있어요." };
    },
  );
  Object.assign(d.ctx.bridge.brain, { say });
  const started = vi.fn();
  const handle = { hooks: { started }, step: vi.fn(), end: vi.fn() };
  const turns = { begin: vi.fn(() => handle) } as unknown as import("./turn").Turns;
  const soFar = vi.fn();
  const answer = spokenAnswer(d.ctx, {
    turns,
    said: { began: vi.fn() },
    soul: { stop: vi.fn() },
    errands: { step: vi.fn(), finish: vi.fn(async () => {}) },
  });
  const reply = await answer("내일 일정 뭐야", soFar);
  expect(reply.text).toBe("내일은 회의가 두 개 있어요.");
  expect(say).toHaveBeenCalledOnce();
  expect(say.mock.calls[0]?.[0]).toBe("내일 일정 뭐야");
  expect(said[0]?.spoken).toBe(true);
  expect(said[0]?.started).toBe(started);
  expect(soFar).toHaveBeenCalledWith("내일은 회의가 두 개");
  expect(turns.begin).toHaveBeenCalledWith("내일 일정 뭐야", [], true);
});

it("goes with the windows as they are when it is said, the one in use first", async () => {
  const d = desk();
  const wm = testWindowManager();
  wm.connect((published) => takeDesk(d.store, published));
  Object.assign(d.ctx, { wm });
  await wm.edit([
    { op: "adopt", id: "endue.git", title: "Git" },
    { op: "adopt", id: "endue.notes", title: "메모" },
  ]);
  const { answer, seen } = speaking(d);
  const inUse = () => {
    const window = seen.at(-1)?.windows[0];
    return [window?.id, window?.focused, window?.panes[0]?.title];
  };
  await wm.edit([{ op: "focus", window: "endue.git" }]);
  await answer("이 창 닫아 줘");
  expect(inUse()).toEqual(["endue.git", true, "Git"]);
  await wm.edit([{ op: "focus", window: "endue.notes" }]);
  await answer("이 창 닫아 줘");
  expect(inUse()).toEqual(["endue.notes", true, "메모"]);
  expect(seen[1]?.desktops?.some((one) => one.current)).toBe(true);
});

it("is said all the same where the desk cannot be read", async () => {
  const d = desk();
  const snapshot = vi.fn(async () => {
    throw new Error("the window manager does not answer");
  });
  Object.assign(d.ctx, { wm: { snapshot } });
  const { answer, seen, end } = speaking(d);
  expect((await answer("내일 일정 뭐야")).text).toBe("네");
  expect(snapshot).toHaveBeenCalledOnce();
  expect(seen).toEqual([undefined]);
  expect(end).toHaveBeenCalledWith({ text: "네" });
});

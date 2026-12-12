// Acceptance test of #1281 (JV-11): the runtime keeps the core's attention state, from one
// attention.get and then every attention.changed; a change newer than the answer wins.
import type { AttentionState, BridgeEvent } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { Attention, followAttention, OPEN } from "./state";

const meeting: AttentionState = {
  active: ["meeting"],
  unknown: [],
  voice: false,
  hud: true,
  listen: true,
  app: "zoom.us",
  since: "2026-12-12T10:00:00.000Z",
};

function core(answer: AttentionState) {
  let listener: ((e: BridgeEvent) => void) | undefined;
  let resolve: (v: { state: AttentionState }) => void = () => {};
  const calls: string[] = [];
  return {
    calls,
    emit: (state: AttentionState) =>
      listener?.({ event: "attention.changed", data: { state } } as BridgeEvent),
    answer: () => resolve({ state: answer }),
    client: {
      call: (method: string) => {
        calls.push(method);
        return new Promise((r) => {
          resolve = r as typeof resolve;
        });
      },
      onEvent: (l: (e: BridgeEvent) => void) => {
        listener = l;
        return () => {
          listener = undefined;
        };
      },
    },
  };
}

describe("the attention state", () => {
  it("follows attention.changed after one attention.get", async () => {
    const attention = new Attention();
    const changes: AttentionState[] = [];
    attention.watch((s) => changes.push(s));
    const fake = core(meeting);
    const off = followAttention(attention, fake.client as never);
    expect(fake.calls).toEqual(["attention.get"]);
    expect(attention.now()).toBe(OPEN);
    fake.answer();
    await Promise.resolve();
    await Promise.resolve();
    expect(attention.holds("meeting")).toBe(true);
    fake.emit(OPEN);
    expect(attention.now().voice).toBe(true);
    expect(changes).toHaveLength(2);
    // The same state again tells nobody.
    fake.emit({ ...OPEN, since: "later" });
    expect(changes).toHaveLength(2);
    off();
    fake.emit(meeting);
    expect(attention.holds("meeting")).toBe(false);

    // A change that came before the answer is newer than it.
    const second = new Attention();
    const late = core(meeting);
    followAttention(second, late.client as never);
    late.emit(OPEN);
    late.answer();
    await Promise.resolve();
    await Promise.resolve();
    expect(second.holds("meeting")).toBe(false);
  });
});

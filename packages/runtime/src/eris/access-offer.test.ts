// @vitest-environment jsdom
// When a line needed a permission the system has not given (JV-20b, ADR 0644): a command of her
// turn answered an error, its family names the permissions it rests on, and system.access says
// one is off. Once the turn ends she says so in one line and offers to open it, answered in words,
// at most once a day per permission.
import type { BridgeEvent, SystemAccessNeed } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { accessOfferLine, mountAccessOffer, needsOf, OFFERED_KEY } from "./access-offer";
import { erisText } from "./copy";
import { answerOffer } from "./offer";

const DAY = 24 * 60 * 60_000;
const NOON = new Date(2026, 11, 12, 12, 0).getTime();

const ACCESS: SystemAccessNeed[] = [
  { need: "microphone", state: "granted" },
  { need: "accessibility", state: "denied" },
  { need: "screenRecording", state: "granted" },
  { need: "calendar", state: "granted" },
  { need: "contacts", state: "restricted" },
];

function desk(needs: SystemAccessNeed[] = ACCESS) {
  const store = new Store(emptyState("ko"));
  const said: string[] = [];
  const kept = new Map<string, unknown>();
  let now = NOON;
  const listeners = new Set<(event: BridgeEvent) => void>();
  const call = vi.fn(async (method: string, _params?: unknown) =>
    method === "system.access" ? { needs } : { opened: true },
  );
  const core = {
    call,
    onEvent: (listener: (event: BridgeEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const ctx = {
    store,
    wall: () => now,
    eris: { say: (text: string) => said.push(text), setState: () => {} },
    bridge: {
      storage: {
        get: async (key: string) => kept.get(key),
        set: async (key: string, value: unknown) => void kept.set(key, value),
      },
    },
    runtime: {},
  } as unknown as Pick<ShellCtx, "store" | "eris" | "bridge" | "runtime" | "wall">;
  const off = mountAccessOffer(ctx, core as never, { speak: () => null });
  const emit = (event: BridgeEvent) => {
    for (const listener of listeners) listener(event);
  };
  const failed = async (turnId: string, command: string, end = "completed") => {
    emit({
      event: "brain.turn",
      data: {
        turnId,
        kind: "tool-result",
        tool: { callId: `${turnId}-1`, command, provider: "endue.computer", ok: false },
      },
    } as BridgeEvent);
    emit({ event: "brain.turn", data: { turnId, kind: end } } as BridgeEvent);
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
  };
  return {
    store,
    said,
    kept,
    call,
    off,
    failed,
    ctx,
    later: (ms: number) => {
      now += ms;
    },
  };
}

describe("an offer when a line needed a permission that is off", () => {
  it("names what a failed command rests on", () => {
    expect(needsOf("endue.computer.click")).toEqual({
      feature: "computer",
      needs: ["accessibility", "screenRecording"],
    });
    for (const tool of ["look", "zoom", "read"])
      expect(needsOf(`endue.computer.${tool}`)?.needs).toEqual(["screenRecording"]);
    expect(needsOf("endue.system.screenshot")?.needs).toEqual(["screenRecording"]);
    expect(needsOf("desk.contacts.find")?.needs).toEqual(["contacts"]);
    expect(needsOf("desk.reminders.find")?.needs).toEqual(["reminders"]);
    expect(needsOf("desk.safari.tabs")).toEqual({ feature: "automation", needs: ["automation"] });
    expect(needsOf("desk.apple-mail.find")?.needs).toEqual(["automation"]);
    expect(needsOf("endue.notes.new")).toBeUndefined();
  });

  it("a failed command that needs a blocked permission brings one offer after the turn", async () => {
    const d = desk();
    await d.failed("t1", "endue.computer.click");
    expect(d.said).toEqual([accessOfferLine("ko", "computer", "accessibility")]);
    expect(d.said[0]).toContain(erisText("ko", "need.accessibility"));
    expect(d.said[0]).toContain(erisText("ko", "feature.computer"));
    const back = await answerOffer(d.ctx as never, "응");
    expect(back).toBe(erisText("ko", "offer.yes"));
    expect(d.call).toHaveBeenCalledWith("system.accessOpen", { need: "accessibility" });
  });

  it("no lets it go", async () => {
    const d = desk();
    await d.failed("t1", "desk.contacts.find", "error");
    expect(d.said).toHaveLength(1);
    expect(await answerOffer(d.ctx as never, "아니")).toBe(erisText("ko", "offer.no"));
    expect(d.call).not.toHaveBeenCalledWith("system.accessOpen", expect.anything());
  });

  it("at most once a day per permission", async () => {
    const d = desk();
    await d.failed("t1", "endue.computer.click");
    await d.failed("t2", "endue.computer.type");
    expect(d.said).toHaveLength(1);
    expect(d.kept.get(OFFERED_KEY)).toEqual({ accessibility: "2026-12-12" });
    // Another permission the same day is its own.
    await d.failed("t3", "desk.contacts.find");
    expect(d.said).toHaveLength(2);
    d.later(DAY);
    await d.failed("t4", "endue.computer.click");
    expect(d.said).toHaveLength(3);
  });

  it("a failure whose permission is allowed brings no offer", async () => {
    const d = desk(ACCESS.map((n) => ({ ...n, state: "granted" })));
    await d.failed("t1", "endue.computer.click");
    await d.failed("t2", "endue.notes.new");
    expect(d.said).toEqual([]);
  });

  it("a command that answered brings nothing, and the desk stops listening when unmounted", async () => {
    const d = desk();
    d.off();
    await d.failed("t1", "endue.computer.click");
    expect(d.said).toEqual([]);
  });
});

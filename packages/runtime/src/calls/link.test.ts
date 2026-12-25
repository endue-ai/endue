/** One call over the bridge (ADR 0966): what it tells, in whatever order the desk says it. */
import type { BridgeEvent } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { type Core, place, type Ring, regionOf } from "./link";

const LINE = { number: "02-1234-5678", region: "KR", lang: "ko" } as const;

function desk(early: BridgeEvent[] = [], fails: readonly string[] = []) {
  const did: string[] = [];
  const told: string[] = [];
  let listener: ((event: BridgeEvent) => void) | undefined;
  const tell = (event: string, data: object) => listener?.({ event, data } as BridgeEvent);
  const core = {
    onEvent: (on: (event: BridgeEvent) => void) => {
      listener = on;
      return () => {
        listener = undefined;
      };
    },
    call: async (method: string, params: Record<string, unknown>) => {
      did.push(method);
      if (method === "call.start") for (const event of early) listener?.(event);
      if (fails.includes(method)) throw new Error("no");
      if (method === "call.start") return { call: "call-1" };
      if (method === "audio.capture.start") {
        expect(params.app).toMatchObject({ quiet: true });
        return { captureId: "heard-1" };
      }
      return {};
    },
  } as unknown as Core;
  const ring: Ring = {
    waits: (state) => told.push(state),
    answered: () => told.push("answered"),
    heard: (n, text, final) => told.push(`${n} ${text}${final ? "." : ""}`),
    ended: (reason) => told.push(`ended ${reason}`),
  };
  const changed = (state: string, more: object = {}) =>
    tell("call.changed", { call: "call-1", state, ...more });
  return { core, ring, did, told, tell, changed, listens: () => listener !== undefined };
}

const settle = () => new Promise((done) => setTimeout(done, 0));

describe("a call over the bridge", () => {
  it("tells how it goes on, hears them and hangs up once", async () => {
    const d = desk();
    const placed = await place(d.core, LINE, d.ring);
    d.changed("press");
    d.changed("calling");
    d.changed("talking", { pid: 77 });
    await settle();
    d.tell("audio.heard", { captureId: "heard-1", text: "네, 소담", final: false, line: 0 });
    d.tell("audio.heard", { captureId: "other", text: "아니", final: true, line: 0 });
    d.tell("call.changed", { call: "call-9", state: "ended", reason: "hung_up" });
    placed.end();
    placed.end();
    d.changed("ended", { reason: "stopped" });
    expect(d.told).toEqual(["press", "calling", "answered", "0 네, 소담", "ended stopped"]);
    expect(d.did).toEqual(["call.start", "audio.capture.start", "call.end", "audio.capture.stop"]);
    expect(d.listens()).toBe(false);
  });

  it("keeps what comes before the call has its number, in order", async () => {
    const early = ["calling", "ended"].map(
      (state) =>
        ({
          event: "call.changed",
          data: { call: "call-1", state, ...(state === "ended" ? { reason: "voice" } : {}) },
        }) as BridgeEvent,
    );
    const d = desk(early);
    await place(d.core, LINE, d.ring);
    expect(d.told).toEqual(["calling", "ended voice"]);
    expect(d.listens()).toBe(false);
  });

  it("a call that could not be placed leaves nothing behind", async () => {
    const d = desk([], ["call.start"]);
    await expect(place(d.core, LINE, d.ring)).rejects.toThrow();
    expect(d.told).toEqual([]);
    expect(d.listens()).toBe(false);
  });

  it("one she cannot hear is hung up, and so is one whose sound the person stops", async () => {
    const deaf = desk([], ["audio.capture.start"]);
    await place(deaf.core, LINE, deaf.ring);
    deaf.changed("talking");
    await settle();
    expect(deaf.told).toEqual(["answered", "ended failed"]);
    expect(deaf.did).toContain("call.end");
    const d = desk();
    await place(d.core, LINE, d.ring);
    d.changed("talking");
    await settle();
    d.tell("audio.ended", { captureId: "heard-1", reason: "stopped_by_person" });
    expect(d.told).toEqual(["answered", "ended stopped"]);
    // The capture is gone already: it is not ended twice.
    expect(d.did.filter((m) => m === "audio.capture.stop")).toEqual([]);
  });

  it("a capture that starts after the call went is let go", async () => {
    const d = desk();
    await place(d.core, LINE, d.ring);
    d.changed("talking");
    d.changed("ended", { reason: "hung_up" });
    await settle();
    expect(d.told).toEqual(["answered", "ended hung_up"]);
    expect(d.did.at(-1)).toBe("audio.capture.stop");
  });
});

describe("the country numbers are written for", () => {
  it("is the computer's, else the language's", () => {
    expect(regionOf("ko", ["ko-KR", "en-US"])).toBe("KR");
    expect(regionOf("en", ["en-GB"])).toBe("GB");
    expect(regionOf("zh", ["zh-Hant-TW"])).toBe("TW");
    expect(regionOf("ja", ["ja"])).toBe("JP");
    expect(regionOf("de", [])).toBe("DE");
  });
});

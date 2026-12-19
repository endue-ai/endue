/**
 * Acceptance tests of #1735 (ADR 0832): one live subtitles session over a fake core and brain. It
 * hears the app the core picks line by line and never the microphone unless asked; each line that
 * ended is translated and shows in the desk's language, the heard words while it comes; nothing
 * shows while the screen is shared; a meeting that ends ends it; and its end hands the transcript
 * over for her summary and stops every capture.
 */
import type { AttentionSignal, AttentionState, BridgeEvent } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { Attention, OPEN } from "../attention/state";
import type { HudSubtitles } from "../eris/hud";
import type { AskRequest } from "../propose/asker";
import { type Ended, Session, type SessionDeps } from "./session";

const state = (active: AttentionSignal[]): AttentionState => ({ ...OPEN, active, since: "" });

function fake(over: Partial<SessionDeps> = {}) {
  const calls: Array<[string, Record<string, unknown>]> = [];
  const listeners = new Set<(event: BridgeEvent) => void>();
  let next = 0;
  const core = {
    call: (async (method: string, params: Record<string, unknown>) => {
      calls.push([method, params]);
      if (method === "audio.capture.start") {
        next += 1;
        return params.app
          ? { captureId: `a-${next}`, app: { pid: 600, name: "zoom.us" } }
          : { captureId: `a-${next}` };
      }
      return {};
    }) as never,
    onEvent: (listener: (event: BridgeEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const emit = (event: BridgeEvent) => {
    for (const listener of [...listeners]) listener(event);
  };
  const heard = (line: number, text: string, final: boolean, captureId = "a-1") =>
    emit({ event: "audio.heard", data: { captureId, text, final, line } });
  const asked: AskRequest[] = [];
  const views: Array<HudSubtitles | null> = [];
  const ended: Ended[] = [];
  const room = new Attention();
  const deps: SessionDeps = {
    core,
    room,
    lang: () => "ko",
    from: () => "en",
    mine: () => false,
    names: () => ["Mina"],
    ask: async (request) => {
      asked.push(request);
      const ns = [...request.prompt(32000).matchAll(/^(\d+): /gmu)].map((m) => Number(m[1]));
      return { value: { lines: ns.map((n) => ({ n, text: `번역 ${n}` })) }, text: "" };
    },
    show: (view) => views.push(view),
    silent: () => {},
    ended: (end) => ended.push(end),
    clock: { after: () => () => {} },
    ...over,
  };
  return { session: new Session(deps), calls, emit, heard, asked, views, ended, room };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("a live subtitles session", () => {
  it("hears the app the core picks, line by line, and not the microphone", async () => {
    const { session, calls } = fake();
    expect(await session.start()).toBeUndefined();
    expect(calls).toEqual([
      [
        "audio.capture.start",
        {
          scope: { permission: "audio:capture" },
          app: {},
          transcribe: { lang: "en", lines: true },
        },
      ],
    ]);
    expect(session.app()).toBe("zoom.us");
  });

  it("shows each line as heard, then in the desk's language", async () => {
    const { session, heard, views, asked } = fake();
    await session.start();
    heard(0, "Can we ship", false);
    expect(views.at(-1)).toEqual({
      app: "zoom.us",
      pid: 600,
      lines: [{ text: "Can we ship", pending: true }],
    });
    heard(0, "Mina, can we ship on Friday?", true);
    expect(views.at(-1)?.lines[0]).toEqual({
      text: "Mina, can we ship on Friday?",
      pending: true,
      asked: "you",
    });
    await settle();
    expect(asked).toHaveLength(1);
    expect(views.at(-1)?.lines[0]).toEqual({ text: "번역 0", asked: "you" });
  });

  it("shows nothing while the screen is shared, nor what was said meanwhile", async () => {
    const { session, heard, views, room } = fake();
    await session.start();
    heard(0, "Before the sharing started here.", true);
    room.take(state(["sharing"]));
    expect(views.at(-1)).toBeNull();
    heard(1, "Said while the screen was shared.", true);
    expect(views.at(-1)).toBeNull();
    room.take(state([]));
    heard(2, "Said once the sharing ended.", true);
    await settle();
    expect(views.at(-1)?.lines.map((l) => l.text)).toEqual(["번역 2"]);
  });

  it("ends with the meeting, stopping its captures and handing over the transcript", async () => {
    const { session, heard, room, calls, ended, views } = fake();
    room.take(state(["meeting"]));
    await session.start();
    heard(0, "We agreed to ship in May.", true);
    await settle();
    room.take(state([]));
    await settle();
    await settle();
    expect(calls.filter(([m]) => m === "audio.capture.stop")).toEqual([
      ["audio.capture.stop", { captureId: "a-1", scope: { permission: "audio:capture" } }],
    ]);
    expect(ended).toEqual([
      { app: "zoom.us", lines: [{ heard: "We agreed to ship in May.", text: "번역 0" }] },
    ]);
    expect(views.at(-1)).toBeNull();
  });

  it("hears the person's own words only when they asked", async () => {
    const { session, calls, heard, views } = fake({ mine: () => true });
    await session.start();
    const starts = calls.filter(([m]) => m === "audio.capture.start");
    expect(starts).toHaveLength(2);
    expect(starts[1]?.[1]).toEqual({
      scope: { permission: "audio:capture" },
      transcribe: { lang: "en", lines: true },
    });
    heard(0, "I will send the deck today.", true, "a-2");
    expect(views.at(-1)?.lines.at(-1)).toMatchObject({ mine: true });
  });

  it("answers why it could not start", async () => {
    const refusing = (code: string, message = "") =>
      fake({
        core: {
          call: (async () => {
            throw Object.assign(new Error(message), { code });
          }) as never,
          onEvent: () => () => {},
        },
      }).session;
    expect(await refusing("not_found").start()).toBe("none");
    expect(await refusing("unsupported", "macOS 14.2 or later").start()).toBe("unsupported");
    expect(await refusing("unsupported", "cannot turn speech into words").start()).toBe("unheard");
    expect(await refusing("forbidden").start()).toBe("refused");
  });
});

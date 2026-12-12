// The person's voice for the voice check (ADR 0613): three sayings learned through the core, a
// refused one asked again once, and one command that only the desk runs.
import { describe, expect, it, vi } from "vitest";
import type { CaptureFrame, MicCapture, ShellBridge } from "../bridge/types";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import {
  learnVoice,
  mountVoicePrint,
  type SpeakerModelHost,
  type SpeakerModelStatus,
  VOICE_COMMAND,
  type VoicePrint,
} from "./voice-print";

type Capture = NonNullable<ShellBridge["audio"]["capture"]>;

/** A microphone where each capture hears one saying: a second of voice, then quiet. */
function sayings(refuse = false) {
  const stop = vi.fn(async () => {});
  const capture = vi.fn(async (onFrame: (frame: CaptureFrame) => void) => {
    if (refuse) return null;
    queueMicrotask(() => {
      for (let i = 0; i < 90; i++) {
        const loud = i < 50;
        onFrame({
          samples: new Int16Array(320).fill(loud ? 3000 : 0),
          sampleRate: 16000,
          rmsDb: loud ? -20 : -70,
          peakDb: loud ? -17 : -70,
          atMs: i * 20,
        });
      }
    });
    return { captureId: "c", stop } satisfies MicCapture;
  });
  return capture as unknown as Capture;
}

function print(answers: (number | Error)[]): VoicePrint & { learn: ReturnType<typeof vi.fn> } {
  const learn = vi.fn(async () => {
    const next = answers.shift();
    if (next instanceof Error || next === undefined) throw next ?? new Error("no more");
    return next;
  });
  return { learn, check: vi.fn(), forget: vi.fn(async () => {}) };
}

describe("learning the voice", () => {
  it("learns three sayings, showing each line to read", async () => {
    const voice = print([1, 2, 3]);
    const asked: number[] = [];
    await expect(
      learnVoice({ capture: sayings(), print: voice, ask: (n) => asked.push(n) }),
    ).resolves.toBe(true);
    expect(asked).toEqual([1, 2, 3]);
    expect(voice.learn).toHaveBeenCalledTimes(3);
    const first = voice.learn.mock.calls[0]?.[0] as unknown as Int16Array;
    expect(first.length).toBeGreaterThan(16000);
  });

  it("asks a refused saying again once, and gives up after that or without a microphone", async () => {
    const again = print([1, new Error("too short"), 2, 3]);
    const asked: number[] = [];
    await expect(
      learnVoice({ capture: sayings(), print: again, ask: (n) => asked.push(n) }),
    ).resolves.toBe(true);
    expect(asked).toEqual([1, 2, 2, 3]);

    const refused = print([1, new Error("short"), new Error("short"), 2]);
    await expect(learnVoice({ capture: sayings(), print: refused, ask: () => {} })).resolves.toBe(
      false,
    );

    const deaf = print([1]);
    await expect(learnVoice({ capture: sayings(true), print: deaf, ask: () => {} })).resolves.toBe(
      false,
    );
    expect(deaf.learn).not.toHaveBeenCalled();
  });
});

const ready: SpeakerModelStatus = {
  version: "v1",
  local: true,
  phase: "ready",
  size: 39_593_766,
  received: 39_593_766,
};

/** A desk with a speaker model and a core that keeps `kept` sayings. */
function desk(kept = 3, learned: (number | Error)[] = []) {
  const defined = new Map<string, { run: (args: unknown, from: { caller?: string }) => unknown }>();
  const host: SpeakerModelHost = {
    status: vi.fn(async () => ready),
    choose: vi.fn(async (_v: string, local: boolean) => ({
      ...ready,
      local,
      phase: "idle" as const,
    })),
    retry: vi.fn(async () => ready),
    remove: vi.fn(async () => ({ ...ready, local: false, phase: "idle" as const, received: 0 })),
  };
  const voice = print(learned);
  const notify = vi.fn();
  const ctx = {
    store: new Store(emptyState("en")),
    bridge: { audio: { capture: sayings(), speaker: voice }, speakerModel: host },
    runtime: {
      notify,
      commands: {
        define: (
          id: string,
          spec: { run: (args: unknown, from: { caller?: string }) => unknown },
        ) => {
          defined.set(id, spec);
          return () => defined.delete(id);
        },
      },
    },
  } as unknown as ShellCtx;
  const core = {
    call: vi.fn(async (method: string) =>
      method === "store.get" ? { value: kept ? { sayings: Array(kept).fill("0.1") } : null } : {},
    ),
  };
  const off = mountVoicePrint(ctx, core as never);
  const run = (action: string, caller = "desk") =>
    defined.get(VOICE_COMMAND)?.run({ action }, { caller });
  return { off, run, host, voice, defined, notify };
}

describe("desk.eris.voice", () => {
  it("answers with the model and the sayings learned", async () => {
    const d = desk(3);
    await expect(d.run("status")).resolves.toEqual({ model: ready, sayings: 3, learning: false });
    d.off();
    expect(d.defined.has(VOICE_COMMAND)).toBe(false);
  });

  it("learn forgets the old voice, shows the three lines, and says when it is learned", async () => {
    const d = desk(0, [1, 2, 3]);
    await d.run("learn");
    expect(d.voice.forget).toHaveBeenCalledOnce();
    expect(d.voice.learn).toHaveBeenCalledTimes(3);
    const titles = d.notify.mock.calls.map(([n]) => (n as { title: string }).title);
    expect(titles).toHaveLength(4);
    expect(titles[0]).toContain("1");
    expect(titles.at(-1)).toBe("I know your voice now. A number said aloud goes ahead only in it.");
  });

  it("only the desk runs it: an app never turns the check off", async () => {
    const d = desk(3);
    expect(() => d.run("forget", "com.example.app")).toThrow("the desk alone runs this");
    expect(d.voice.forget).not.toHaveBeenCalled();
  });

  it("removing the model forgets the voice first, so no spoken number is refused for good", async () => {
    const d = desk(3);
    await d.run("remove");
    expect(d.voice.forget).toHaveBeenCalledOnce();
    expect(d.host.remove).toHaveBeenCalledOnce();
    await d.run("download");
    expect(d.host.choose).toHaveBeenCalledWith("v1", true);
    await d.run("stop");
    expect(d.host.choose).toHaveBeenCalledWith("v1", false);
  });

  it("is not there where the desk has no speaker model", () => {
    const defined = vi.fn();
    const ctx = {
      store: new Store(emptyState("en")),
      bridge: {},
      runtime: { commands: { define: defined } },
    } as unknown as ShellCtx;
    mountVoicePrint(ctx, { call: vi.fn() } as never)();
    expect(defined).not.toHaveBeenCalled();
  });
});

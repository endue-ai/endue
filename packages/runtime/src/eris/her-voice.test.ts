// @vitest-environment jsdom
// Her one voice on the desk (ADR 0772): every line of hers goes through endue AI while it speaks for
// her, her ack follows her answer, and a line endue AI missed in passing goes on in a woman's voice.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ShellCtx } from "../shell/context";
import type { CloudSpoken, CloudVoiceHost } from "./cloud-voice";
import { herVoice, herVoices } from "./her-voice";
import { type ErisVoiceHost, erisVoices, STAND_IN_VOICE } from "./local-voice";

const said = () => ({ done: Promise.resolve(), stop: vi.fn() });

/** endue AI answering each sentence with `spoken`. */
function cloud(spoken: CloudSpoken): CloudVoiceHost {
  return {
    ready: vi.fn(async () => true),
    dictate: vi.fn(async () => ({ ok: true as const, text: "" })),
    speech: vi.fn(async () => spoken),
  };
}

/** The desk's voices, with endue AI's. */
function native(spoken: CloudSpoken) {
  return {
    status: vi.fn(),
    choose: vi.fn(),
    later: vi.fn(),
    retry: vi.fn(),
    speak: vi.fn((_text: string, _lang: string, _voice?: string) => said()),
    cloud: cloud(spoken),
  } satisfies ErisVoiceHost;
}

/** A desk as the mounts see it: her voices, the desk's store, its notices. */
function desk(voice: ErisVoiceHost): ShellCtx {
  return {
    bridge: { voice, storage: { get: async () => undefined, set: async () => {} } },
    store: { get: () => ({ lang: "ko", modes: [], modeId: "" }) },
    runtime: { notify: vi.fn() },
  } as unknown as ShellCtx;
}

describe("her one voice on the desk", () => {
  it("is made once per desk, and a line she says first goes through endue AI", async () => {
    const voice = native({ ok: true, format: "mp3", data: "clip" });
    const ctx = desk(voice);
    expect(herVoices(ctx)).toBe(herVoices(ctx));
    expect(herVoices(desk(voice))).not.toBe(herVoices(ctx));
    herVoice(ctx)("타이머가 끝났어요.", "ko");
    await vi.waitFor(() => expect(voice.cloud.speech).toHaveBeenCalled());
    expect(voice.cloud.speech).toHaveBeenCalledWith("타이머가 끝났어요.", "ko", 0);
  });

  it("while endue AI rests, her ack is the desk's own, as her answer is", async () => {
    const voice = native({ ok: false, reason: "closed" });
    const voices = erisVoices(voice, () => undefined);
    await voices.aloud("하나.", "ko")?.done;
    expect(voice.speak).toHaveBeenCalledWith("하나.", "ko");
    voice.speak.mockClear();
    expect(voices.acks.say("ko")).not.toBeNull();
    expect(voice.speak).toHaveBeenCalledTimes(1);
    expect(voice.speak.mock.calls[0]?.[2]).toBeUndefined();
  });

  it("a line endue AI missed in passing goes on in the voice standing in for hers", async () => {
    const voice = native({ ok: false, reason: "failed" });
    await erisVoices(voice, () => undefined).aloud("하나.", "ko")?.done;
    expect(voice.speak).toHaveBeenCalledWith("하나.", "ko", STAND_IN_VOICE);
  });

  it("no part of the desk says her lines in the desk's voice alone", () => {
    const root = join(__dirname, "..");
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return files(path);
        return path.endsWith(".ts") && !path.endsWith(".test.ts") ? [path] : [];
      });
    const alone = files(root).filter((path) =>
      /replyVoice\(ctx\b/.test(readFileSync(path, "utf8")),
    );
    expect(alone).toEqual([]);
  });
});

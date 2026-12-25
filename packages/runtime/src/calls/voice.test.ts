/** Her voice on the phone (ADR 0966): fetched ahead, asked twice, and never a line half said. */
import { describe, expect, it, vi } from "vitest";
import type { CloudSpoken, CloudVoiceHost } from "../eris/cloud-voice";
import type { VoiceOutHost, VoicePlayed } from "../eris/voice-out";
import { CallVoice } from "./voice";

const clip = (): CloudSpoken => ({ ok: true, data: "AAAA" }) as CloudSpoken;
const missed = (reason: string): CloudSpoken => ({ ok: false, reason }) as CloudSpoken;

function rig(speech: (text: string, n: number) => Promise<CloudSpoken>) {
  const asked: string[] = [];
  const cloud = {
    ready: async () => true,
    speech: (text: string) => {
      asked.push(text);
      return speech(text, asked.length);
    },
  } as unknown as CloudVoiceHost;
  const played: string[] = [];
  let tell: ((played: VoicePlayed) => void) | undefined;
  let reason: VoicePlayed["reason"] = "done";
  const out: VoiceOutHost = {
    play: async (line, _samples, _rate, last) => {
      if (last === false) return;
      played.push(line);
      queueMicrotask(() => tell?.({ line, reason }));
    },
    hush: async () => {},
    onPlayed: (listener) => {
      tell = listener;
      return () => {
        tell = undefined;
      };
    },
  };
  const voice = new CallVoice(cloud, async () => ({
    samples: new Float32Array(160),
    sampleRate: 16_000,
  }));
  return { voice, out, asked, played, ends: (how: VoicePlayed["reason"]) => (reason = how) };
}

describe("her voice in a call", () => {
  it("is fetched ahead once and said from what was fetched, sentence by sentence", async () => {
    const d = rig(async () => clip());
    expect(await d.voice.ready("안녕하세요. 예약하려고요.", "ko")).toBeUndefined();
    const { length } = d.asked;
    expect(length).toBeGreaterThan(0);
    expect(await d.voice.say("안녕하세요. 예약하려고요.", "ko", d.out)).toBe(true);
    expect(d.asked).toHaveLength(length);
    expect(d.played).toHaveLength(length);
    // The same words in another language are another line.
    await d.voice.ready("안녕하세요. 예약하려고요.", "en");
    expect(d.asked.length).toBeGreaterThan(length);
  });

  it("asks a second time, and tells why when it fails again", async () => {
    const once = rig(async (_, n) => (n === 1 ? missed("failed") : clip()));
    expect(await once.voice.ready("네.", "ko")).toBeUndefined();
    const never = rig(async () => {
      throw new Error("offline");
    });
    expect(await never.voice.ready("네.", "ko")).toBe("failed");
    expect(never.asked).toHaveLength(2);
    // It is asked for anew the next time.
    await never.voice.ready("네.", "ko");
    expect(never.asked).toHaveLength(4);
    // Signed out does not change by asking.
    const out = rig(async () => missed("signed_out"));
    expect(await out.voice.ready("네.", "ko")).toBe("signed_out");
    expect(out.asked).toHaveLength(1);
  });

  it("does not wait for a sentence that never comes", async () => {
    vi.useFakeTimers();
    const d = rig(() => new Promise(() => {}));
    const why = d.voice.ready("네.", "ko");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await why).toBe("timeout");
    vi.useRealTimers();
  });

  it("a line cut off or without its sound was not said", async () => {
    const d = rig(async () => missed("failed"));
    expect(await d.voice.say("네.", "ko", d.out)).toBe(false);
    expect(d.played).toEqual([]);
  });
});

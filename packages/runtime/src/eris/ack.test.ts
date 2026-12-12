// Her short ack while the brain thinks (#1271, ADR 0611).
import { LANGUAGES } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { ACK_COUNT, ackPicker, acks, ackVoice } from "./ack";
import type { CloudVoiceHost } from "./cloud-voice";
import type { Speech } from "./talk-types";

const speech = (): Speech => ({ done: Promise.resolve(), stop: () => {} });

/** A store in memory, as the desk's store answers. */
function store() {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async <T>(key: string) => data.get(key) as T | undefined,
    set: async (key: string, value: unknown) => void data.set(key, value),
  };
}

describe("her acks", () => {
  it("picks a short ack in the desk's language and never the same twice", () => {
    for (const lang of LANGUAGES) {
      const all = acks(lang);
      expect(all).toHaveLength(ACK_COUNT);
      expect(new Set(all).size).toBe(ACK_COUNT);
      for (const text of all) {
        expect(text.length).toBeGreaterThan(0);
        expect(text.length).toBeLessThanOrEqual(20);
      }
    }
    let n = 0;
    const randoms = [0, 0, 0.99, 0.99, 0.5, 0.2, 0.2, 0.7];
    const pick = ackPicker(() => randoms[n++ % randoms.length] ?? 0);
    let last = "";
    for (let i = 0; i < 20; i++) {
      const { text } = pick("ko");
      expect(text).not.toBe(last);
      expect(acks("ko")).toContain(text);
      last = text;
    }
  });

  it("with endue AI's voice, says only acks kept on this computer, fetched once", async () => {
    const kept = store();
    const host: CloudVoiceHost = {
      ready: vi.fn(async () => true),
      dictate: vi.fn(async () => ({ ok: true as const, text: "" })),
      speech: vi.fn(async (text: string) => ({
        ok: true as const,
        format: "mp3",
        data: `clip:${text}`,
      })),
    };
    const play = vi.fn((_format: string, _data: string, _text: string) => speech());
    const local = vi.fn(() => speech());
    const voice = ackVoice({ host, on: () => true, local, play, storage: kept, random: () => 0 });
    // Nothing kept yet: no ack, and the acks are fetched in the background.
    expect(voice.say("ko")).toBeNull();
    await vi.waitFor(() => expect(kept.data.size).toBe(ACK_COUNT));
    expect(host.speech).toHaveBeenCalledTimes(ACK_COUNT);
    // Kept: the ack plays from this computer, in her voice, without asking endue AI again.
    expect(voice.say("ko")).not.toBeNull();
    expect(play).toHaveBeenCalledTimes(1);
    const [format, data, text] = play.mock.calls[0] ?? [];
    expect(format).toBe("mp3");
    expect(data).toBe(`clip:${text}`);
    expect(acks("ko")).toContain(text);
    expect(host.speech).toHaveBeenCalledTimes(ACK_COUNT);
    expect(local).not.toHaveBeenCalled();

    // After a restart the kept acks are read back, not fetched.
    const again = ackVoice({ host, on: () => true, local, play, storage: kept });
    await again.warm("ko");
    expect(host.speech).toHaveBeenCalledTimes(ACK_COUNT);
    expect(again.say("ko")).not.toBeNull();
  });

  it("with the desk's own voice, says the ack as it is", () => {
    const local = vi.fn((_text: string, _lang: string) => speech());
    const voice = ackVoice({ on: () => false, local, play: () => null });
    expect(voice.say("en")).not.toBeNull();
    expect(acks("en")).toContain(local.mock.calls[0]?.[0]);
  });
});

// Her short ack while the brain thinks (#1271, ADR 0611).
import { LANGUAGES, type Language } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { ACK_COUNT, ackPicker, acks, ackVoice } from "./ack";
import type { CloudVoiceHost } from "./cloud-voice";
import type { Speech } from "./talk-types";
import { spokenVoice } from "./voice-id";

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
    const voice = ackVoice({ host, on: () => true, play, storage: kept, random: () => 0 });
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

    // After a restart one ack is asked again, to hear her voice; the others are read back.
    const again = ackVoice({ host, on: () => true, play, storage: kept });
    await again.warm("ko");
    expect(host.speech).toHaveBeenCalledTimes(ACK_COUNT + 1);
    expect(again.say("ko")).not.toBeNull();
  });

  it("while endue AI does not speak for her, there is no ack in any other voice (ADR 0827)", () => {
    const play = vi.fn(() => speech());
    const host: CloudVoiceHost = {
      ready: vi.fn(async () => true),
      dictate: vi.fn(async () => ({ ok: true as const, text: "" })),
      speech: vi.fn(async () => ({ ok: true as const, format: "mp3", data: "clip" })),
    };
    expect(ackVoice({ host, on: () => false, play }).say("en")).toBeNull();
    expect(ackVoice({ on: () => true, play }).say("ko")).toBeNull();
    expect(ackVoice({ host, on: () => true, play }).say("es" as Language)).toBeNull();
    expect(play).not.toHaveBeenCalled();
    expect(host.speech).not.toHaveBeenCalled();
  });

  it("acks kept before their voice was named are made again in the voice endue AI reads her in", async () => {
    const kept = store();
    // Kept by an earlier desk, which did not say whose voice they were in.
    for (const [i, text] of acks("ko").entries())
      kept.data.set(`eris.ack.ko.${i + 1}`, { text, format: "mp3", data: "old" });
    const host = voiceHost(() => "male-1");
    const play = vi.fn((_format: string, data: string, _text: string) => speech());
    const voice = ackVoice({ host, on: () => true, play, storage: kept, random: () => 0 });
    await voice.warm("ko");
    expect(host.speech).toHaveBeenCalledTimes(ACK_COUNT);
    expect(voice.say("ko")).not.toBeNull();
    expect(play.mock.calls[0]?.[1]).toMatch(/^male-1:/);
    for (const clip of kept.data.values()) expect(clip).toMatchObject({ voice: "male-1" });
  });

  it("when her answers come in another voice, her acks are made again in it and the old ones are not said", async () => {
    const kept = store();
    let now = "female-1";
    const host = voiceHost(() => now);
    const play = vi.fn((_format: string, _data: string, _text: string) => speech());
    const heard = spokenVoice();
    const voice = ackVoice({ host, on: () => true, play, storage: kept, voice: heard });
    await voice.warm("ko");
    expect(voice.say("ko")).not.toBeNull();
    expect(play.mock.calls.at(-1)?.[1]).toMatch(/^female-1:/);
    // The person picked another voice for her agent: her next answer comes in it.
    now = "male-1";
    heard.heard("male-1");
    // An ack in the old voice is never said, and all of them are made again in the new one.
    const before = play.mock.calls.length;
    const said = voice.say("ko");
    if (said) expect(play.mock.calls.at(-1)?.[1]).toMatch(/^male-1:/);
    else expect(play.mock.calls.length).toBe(before);
    await vi.waitFor(() =>
      expect(
        [...kept.data.values()].every((c) => (c as { voice?: string }).voice === "male-1"),
      ).toBe(true),
    );
    expect(voice.say("ko")).not.toBeNull();
    expect(play.mock.calls.at(-1)?.[1]).toMatch(/^male-1:/);
  });

  it("after a restart, one ack is asked again to hear her voice before the kept ones are said", async () => {
    const kept = store();
    let now = "female-1";
    const host = voiceHost(() => now);
    const play = vi.fn((_format: string, _data: string, _text: string) => speech());
    await ackVoice({ host, on: () => true, play, storage: kept }).warm("ko");
    expect(host.speech).toHaveBeenCalledTimes(ACK_COUNT);
    // Same voice after a restart: one ack asked, the other four read back from this computer.
    const same = ackVoice({ host, on: () => true, play, storage: kept, random: () => 0.99 });
    await same.warm("ko");
    expect(host.speech).toHaveBeenCalledTimes(ACK_COUNT + 1);
    expect(same.say("ko")).not.toBeNull();
    expect(play.mock.calls.at(-1)?.[1]).toMatch(/^female-1:/);
    // Her voice changed while the desk was closed: all of them are made again before any is said.
    now = "male-1";
    const changed = ackVoice({ host, on: () => true, play, storage: kept, random: () => 0.99 });
    await changed.warm("ko");
    expect(host.speech).toHaveBeenCalledTimes(2 * ACK_COUNT + 1);
    expect(changed.say("ko")).not.toBeNull();
    expect(play.mock.calls.at(-1)?.[1]).toMatch(/^male-1:/);
  });

  it("an endue AI that names no voice keeps its acks as before, asked once", async () => {
    const kept = store();
    const host = voiceHost(() => undefined);
    const play = vi.fn((_format: string, _data: string, _text: string) => speech());
    await ackVoice({ host, on: () => true, play, storage: kept }).warm("ko");
    const again = ackVoice({ host, on: () => true, play, storage: kept, random: () => 0 });
    await again.warm("ko");
    // One asked again to hear the voice, which it does not name: the kept ones are said.
    expect(host.speech).toHaveBeenCalledTimes(ACK_COUNT + 1);
    expect(again.say("ko")).not.toBeNull();
  });
});

/** endue AI as the shell reaches it, reading each sentence in the voice `voice()` names now. */
function voiceHost(voice: () => string | undefined): CloudVoiceHost & {
  speech: ReturnType<typeof vi.fn>;
} {
  return {
    ready: vi.fn(async () => true),
    dictate: vi.fn(async () => ({ ok: true as const, text: "" })),
    speech: vi.fn(async (text: string) => {
      const named = voice();
      return {
        ok: true as const,
        format: "mp3",
        data: `${named ?? "unnamed"}:${text}`,
        ...(named ? { voice: named } : {}),
      };
    }),
  };
}

// @vitest-environment jsdom
// Her one voice on the desk (ADR 0773, ADR 0827): every line of hers goes through endue AI while it
// speaks for her, her ack follows her answer, and no voice of the desk's ever says one of her lines.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ShellCtx } from "../shell/context";
import type { CloudSpoken, CloudVoiceHost } from "./cloud-voice";
import { herVoice, herVoices } from "./her-voice";
import { type ErisVoiceHost, erisVoices } from "./local-voice";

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

  it("while endue AI rests, neither her answer nor her ack has a voice", async () => {
    const voice = native({ ok: false, reason: "closed" });
    const voices = erisVoices(voice, () => undefined);
    await voices.aloud("하나.", "ko")?.done;
    expect(voices.aloud("둘.", "ko")).toBeNull();
    expect(voices.acks.say("ko")).toBeNull();
    expect(voices.queue("ko")).toBeNull();
    expect(voice.speak).not.toHaveBeenCalled();
  });

  it("a line endue AI fails or is slow to say is never said in the desk's voice", async () => {
    for (const spoken of [
      { ok: false, reason: "failed" },
      { ok: false, reason: "timeout" },
      { ok: false, reason: "unsupported" },
    ] as const) {
      const voice = native(spoken);
      await erisVoices(voice, () => undefined).aloud("하나.", "ko")?.done;
      expect(voice.speak).not.toHaveBeenCalled();
    }
  });

  it("signed out, or without endue AI, she has no voice at all", () => {
    const { cloud: _cloud, ...without } = native({ ok: true, format: "mp3", data: "clip" });
    const voices = erisVoices(without, () => undefined);
    expect(voices.aloud("하나.", "ko")).toBeNull();
    expect(voices.queue("ko")).toBeNull();
    expect(voices.acks.say("ko")).toBeNull();
    expect(erisVoices(undefined, () => undefined).aloud("하나.", "ko")).toBeNull();
    expect(without.speak).not.toHaveBeenCalled();
  });

  it("no part of the desk says her lines in the desk's own voice", () => {
    const root = join(__dirname, "..");
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return files(path);
        return path.endsWith(".ts") && !path.endsWith(".test.ts") ? [path] : [];
      });
    // Neither the host's local and system voices, her recordings nor the page's Web Speech.
    const alone = files(root).filter((path) =>
      /\.voice\??\.(speak|recording)\(|SpeechSynthesisUtterance/.test(readFileSync(path, "utf8")),
    );
    expect(alone.map((path) => path.slice(root.length + 1))).toEqual([]);
  });
});

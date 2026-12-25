// endue AI's voice for Eris through the shell (ADR 0515): each call goes as `eris_cloud_voice` with
// an id, and its answer comes back as the shell's event for that id; a refused call is a miss, so
// the runtime keeps the desk's own words and voice. Her local and system voices send their samples
// to the page, which plays them through the desk's own output (ADR 0759).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { VoiceOutHost, VoicePlayed } from "@endue-ai/runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cloudVoice, nativeVoice } from "./eris-voice";

const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock("./host", () => native);

const SHELL = join(import.meta.dirname, "../shell/src");
const EVENT = readFileSync(join(SHELL, "eris_cloud_voice.rs"), "utf8").match(
  /pub const EVENT: &str = "([^"]+)";/,
)?.[1];

const VOICE = readFileSync(join(SHELL, "eris_voice.rs"), "utf8");

let heard: ((event: { payload: unknown }) => void) | undefined;
/** The page's listeners for the shell's other events, by event. */
const events = new Map<string, (event: { payload: unknown }) => void>();

beforeEach(() => {
  vi.resetAllMocks();
  heard = undefined;
  events.clear();
  native.listen.mockImplementation(async (event: string, handler: typeof heard) => {
    if (event === EVENT) heard = handler;
    else if (handler) events.set(event, handler);
    return vi.fn();
  });
  native.invoke.mockImplementation(async (_cmd: string, args: { action: string }) =>
    args.action === "status" ? { ready: true } : null,
  );
});

/** The id the page gave its last call of `action`. */
const idOf = (action: string): string =>
  native.invoke.mock.calls.findLast(([, args]) => args.action === action)?.[1].id;

describe("cloudVoice", () => {
  it("the shell names the event the page listens to", () => {
    expect(EVENT).toBe("eris://cloud-voice");
  });

  it("a sentence is asked with an id and its audio read from the answer for that id", async () => {
    const voice = cloudVoice();
    await expect(voice.ready()).resolves.toBe(true);
    const spoken = voice.speech("Good evening.", "en", 2);
    await vi.waitFor(() => expect(idOf("speech")).toBeTruthy());
    expect(native.invoke).toHaveBeenCalledWith("eris_cloud_voice", {
      action: "speech",
      id: idOf("speech"),
      text: "Good evening.",
      lang: "en",
      seq: 2,
    });
    heard?.({ payload: { id: "another", ok: true, format: "mp3", data: "eA==" } });
    heard?.({ payload: { id: idOf("speech"), ok: true, seq: 2, format: "mp3", data: "R29v" } });
    await expect(spoken).resolves.toEqual({ ok: true, format: "mp3", data: "R29v" });
  });

  it("a sentence carries the voice endue AI read it in, where the shell names one", async () => {
    const voice = cloudVoice();
    const spoken = voice.speech("알겠어요.", "ko", 0);
    await vi.waitFor(() => expect(idOf("speech")).toBeTruthy());
    heard?.({
      payload: { id: idOf("speech"), ok: true, seq: 0, format: "mp3", data: "R29v", voice: "v2" },
    });
    await expect(spoken).resolves.toEqual({ ok: true, format: "mp3", data: "R29v", voice: "v2" });
  });

  it("warming asks the shell to find her agent, waits for nothing and never throws", async () => {
    const voice = cloudVoice();
    voice.warm?.();
    expect(native.invoke).toHaveBeenCalledWith("eris_cloud_voice", { action: "warm" });
    native.invoke.mockRejectedValueOnce(new Error("no shell"));
    expect(() => voice.warm?.()).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The shell reads it as one of its own actions.
    expect(readFileSync(join(SHELL, "eris_cloud_voice.rs"), "utf8")).toMatch(/\n\s+Warm \{\},/);
  });

  it("a turn's WAV goes with its length, and a miss says why", async () => {
    const voice = cloudVoice();
    const words = voice.dictate("UklGRg==", 1200, "ko");
    await vi.waitFor(() => expect(idOf("dictate")).toBeTruthy());
    expect(native.invoke).toHaveBeenCalledWith("eris_cloud_voice", {
      action: "dictate",
      id: idOf("dictate"),
      wav: "UklGRg==",
      durationMs: 1200,
      lang: "ko",
    });
    heard?.({ payload: { id: idOf("dictate"), ok: false, reason: "closed" } });
    await expect(words).resolves.toEqual({ ok: false, reason: "closed" });
  });

  it("a shell without the command is a miss, never an error", async () => {
    native.invoke.mockRejectedValue(Error("the CEF shell has no command eris_cloud_voice"));
    const voice = cloudVoice();
    await expect(voice.ready()).resolves.toBe(false);
    await expect(voice.dictate("UklGRg==", 1200, "ko")).resolves.toEqual({
      ok: false,
      reason: "failed",
    });
  });
});

describe("nativeVoice", () => {
  /** The desk's own output: the pieces it was given, and how the test ends a line. */
  function output() {
    const pieces: { line: string; samples: number[]; rate: number; last: boolean }[] = [];
    const ends = new Set<(played: VoicePlayed) => void>();
    const out: VoiceOutHost = {
      play: vi.fn(async (line, samples, rate, last) => {
        pieces.push({ line, samples: [...samples], rate, last });
      }),
      hush: vi.fn(async () => {}),
      onPlayed: (listener) => {
        ends.add(listener);
        return () => ends.delete(listener);
      },
    };
    const played = (played: VoicePlayed) => {
      for (const end of [...ends]) end(played);
    };
    return { out, pieces, played };
  }

  it("the shell names the events the page listens to and takes `pipe`", () => {
    expect(VOICE).toContain('"eris://voice-pcm"');
    expect(VOICE).toContain('"eris://voice-ended"');
    expect(VOICE).toMatch(/pipe: Option<bool>/);
  });

  it("with the desk's output, her line is asked for piped and its pieces play there", async () => {
    const desk = output();
    const voice = nativeVoice(desk.out);
    expect(voice.cuts).toBe(true);
    voice.warm?.();
    expect(native.invoke).toHaveBeenCalledWith("eris_voice", { action: "warm", pipe: true });
    const line = voice.speak("안녕하세요.", "ko");
    await vi.waitFor(() => expect(idOf("speak")).toBeTruthy());
    const id = idOf("speak");
    expect(native.invoke).toHaveBeenCalledWith("eris_voice", {
      action: "speak",
      id,
      text: "안녕하세요.",
      lang: "ko",
      pipe: true,
    });
    const piece = events.get("eris://voice-pcm");
    piece?.({ payload: { id: "another", pcm: "AQA=", rate: 24_000 } });
    piece?.({ payload: { id, pcm: "AQACAA==", rate: 24_000 } });
    events.get("eris://voice-ended")?.({ payload: { id, ok: true } });
    await vi.waitFor(() => expect(desk.pieces).toHaveLength(2));
    expect(desk.pieces.map((p) => [p.samples, p.last])).toEqual([
      [[1, 2], false],
      [[], true],
    ]);
    const cut: string[] = [];
    line.onCut?.((heard) => cut.push(heard));
    desk.played({ line: desk.pieces[0]?.line ?? "", reason: "cut", heard: "잠깐 그만" });
    await line.done;
    expect(cut).toEqual(["잠깐 그만"]);
  });

  it("without it, her line plays in the shell as before and cannot be cut in on", async () => {
    const voice = nativeVoice();
    expect(voice.cuts).toBe(false);
    voice.warm?.();
    expect(native.invoke).toHaveBeenCalledWith("eris_voice", { action: "warm" });
    const line = voice.speak("Hello.", "en");
    expect(line.onCut).toBeUndefined();
    await vi.waitFor(() => expect(idOf("speak")).toBeTruthy());
    expect(native.invoke).toHaveBeenCalledWith("eris_voice", {
      action: "speak",
      id: idOf("speak"),
      text: "Hello.",
      lang: "en",
    });
    events.get("eris://voice-ended")?.({ payload: { id: idOf("speak"), ok: true } });
    await line.done;
  });
});

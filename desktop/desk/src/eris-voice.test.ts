// endue AI's voice for Eris through the shell (ADR 0515): each call goes as `eris_cloud_voice` with
// an id, and its answer comes back as the shell's event for that id; a refused call is a miss, so
// the runtime keeps the desk's own words and voice.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cloudVoice } from "./eris-voice";

const native = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock("./host", () => native);

const SHELL = join(import.meta.dirname, "../shell/src");
const EVENT = readFileSync(join(SHELL, "eris_cloud_voice.rs"), "utf8").match(
  /pub const EVENT: &str = "([^"]+)";/,
)?.[1];

let heard: ((event: { payload: unknown }) => void) | undefined;

beforeEach(() => {
  vi.resetAllMocks();
  heard = undefined;
  native.listen.mockImplementation(async (event: string, handler: typeof heard) => {
    if (event === EVENT) heard = handler;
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

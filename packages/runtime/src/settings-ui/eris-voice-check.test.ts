// @vitest-environment jsdom
// Settings › Eris voice › Voice check (ADR 0613): what the speaker model is and where it comes
// from, each next step as a button, and on or off by whether a voice is learned.

import { afterEach, expect, it, vi } from "vitest";
import type { SpeakerModelStatus, VoiceState } from "../eris/voice-print";
import { mountVoiceCheckSettings } from "./eris-voice-check";

const SIZE = 39_593_766;
const model = (more: Partial<SpeakerModelStatus> = {}): SpeakerModelStatus => ({
  version: "78d4730ad5a6dc1ed86914e2d76c796c6bfc6852",
  local: false,
  phase: "idle",
  size: SIZE,
  received: 0,
  ...more,
});
const state = (more: Partial<VoiceState> = {}): VoiceState => ({
  model: model(),
  sayings: 0,
  learning: false,
  ...more,
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The group over a command that answers `answers` in turn, then the last one again. */
function group(...answers: VoiceState[]) {
  const run = vi.fn(async (_id: string, _args?: unknown) =>
    answers.length > 1 ? answers.shift() : answers[0],
  );
  const drawn = mountVoiceCheckSettings({ commands: { run } as never, language: "en" });
  const button = (key: string) => drawn.el.querySelector<HTMLButtonElement>(`[data-key=${key}]`);
  const shown = (key: string) => button(key)?.hidden === false;
  const status = () => drawn.el.querySelector("[role=status]")?.textContent ?? "";
  return { ...drawn, run, button, shown, status };
}

it("before the model is here it says where it comes from and how large, and offers Download", async () => {
  const g = group(state(), state({ model: model({ local: true, phase: "downloading" }) }));
  try {
    await vi.waitFor(() => expect(g.shown("download")).toBe(true));
    expect(g.el.textContent).toContain("40 MB");
    expect(g.el.textContent).toContain("sherpa-onnx");
    expect(g.status()).toBe("The speaker model is not on this computer.");
    expect(g.shown("learn")).toBe(false);
    g.button("download")?.click();
    await vi.waitFor(() => expect(g.shown("stop")).toBe(true));
    expect(g.run).toHaveBeenLastCalledWith("desk.eris.voice", { action: "download" });
    expect(g.status()).toBe("Downloading the speaker model.");
  } finally {
    g.dispose();
  }
});

it("with the model here it is off until a voice is learned, and on after", async () => {
  const ready = model({ local: true, phase: "ready", received: SIZE });
  const g = group(state({ model: ready }), state({ model: ready, sayings: 3 }));
  try {
    await vi.waitFor(() => expect(g.shown("learn")).toBe(true));
    expect(g.status()).toBe("Off. Learn your voice to turn it on.");
    expect(g.shown("forget")).toBe(false);
    expect(g.shown("remove")).toBe(true);
    g.button("learn")?.click();
    expect(g.status()).toBe("Read each line Eris shows, in your usual voice.");
    await vi.waitFor(() => expect(g.status()).toBe("On. Learned from 3 sayings."));
    expect(g.run).toHaveBeenLastCalledWith("desk.eris.voice", { action: "learn" });
    expect(g.shown("forget")).toBe(true);
  } finally {
    g.dispose();
  }
});

it("a failed download offers Retry, and a failed command says so", async () => {
  const g = group(state({ model: model({ local: true, phase: "error" }) }));
  try {
    await vi.waitFor(() => expect(g.shown("retry")).toBe(true));
    expect(g.status()).toBe("The download failed. Check the connection and try again.");
    g.run.mockRejectedValueOnce(new Error("gone"));
    g.button("retry")?.click();
    await vi.waitFor(() => expect(g.status()).toBe("Could not save this choice. Try again."));
  } finally {
    g.dispose();
  }
});

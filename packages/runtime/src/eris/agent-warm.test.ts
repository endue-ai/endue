// As a spoken turn begins (her ear opens on a click, or her name is heard), the shell is asked to
// find her agent on endue AI, so her answer's first sentence then waits only for her voice: while
// endue AI may speak for her, and never for a shell that cannot, a cloud voice the person turned
// off, endue AI resting, or a wake ear still waiting for her name.
import { describe, expect, it, vi } from "vitest";
import type { CaptureOptions, MicCapture, ShellBridge } from "../bridge/types";
import type { ModeEris } from "../modes/types";
import type { CloudVoiceHost } from "./cloud-voice";
import { captureEar } from "./ear-capture";
import { type ErisVoiceHost, erisVoices } from "./local-voice";
import type { Speech } from "./talk-types";

const played = (): Speech => ({ done: Promise.resolve(), stop: () => {} });

function cloud(over: Partial<CloudVoiceHost> = {}) {
  return {
    ready: vi.fn(async () => true),
    dictate: vi.fn(async () => ({ ok: true, text: "" }) as const),
    speech: vi.fn(async () => ({ ok: true, format: "mp3", data: "c" }) as const),
    warm: vi.fn(),
    ...over,
  };
}

function voices(host: CloudVoiceHost | undefined, eris?: () => ModeEris | undefined) {
  const voice = {
    status: vi.fn(),
    choose: vi.fn(),
    later: vi.fn(),
    retry: vi.fn(),
    speak: vi.fn(played),
    ...(host ? { cloud: host } : {}),
  } satisfies ErisVoiceHost;
  return erisVoices(voice, eris ?? (() => undefined));
}

/** A microphone that opens at once and keeps the options the ear gave it. */
function mic() {
  let options: CaptureOptions | undefined;
  const capture: NonNullable<ShellBridge["audio"]["capture"]> = vi.fn(async (_f, _e, o) => {
    options = o;
    return { captureId: "c1", stop: vi.fn(async () => {}) } satisfies MicCapture;
  });
  return { capture, options: () => options };
}

describe("her ear warming her agent as a turn begins", () => {
  it("asks the shell once for each turn a click opens", async () => {
    const host = cloud();
    const her = voices(host);
    const { capture } = mic();
    await captureEar(capture, "ko", undefined, her.ear);
    await captureEar(capture, "ko", undefined, her.ear);
    expect(host.warm).toHaveBeenCalledTimes(2);
    expect(host.speech).not.toHaveBeenCalled();
    expect(host.dictate).not.toHaveBeenCalled();
  });

  it("asks when her name is heard, not while the ear waits for it", async () => {
    const host = cloud();
    const her = voices(host);
    const m = mic();
    const woke = vi.fn();
    await captureEar(m.capture, "ja", { onWake: woke }, her.ear);
    expect(host.warm).not.toHaveBeenCalled();
    m.options()?.onWake?.(0.9);
    expect(host.warm).toHaveBeenCalledTimes(1);
    expect(woke).toHaveBeenCalledTimes(1);
  });

  it("asks nothing while the person has endue AI's voice off", async () => {
    const host = cloud();
    const off = { manner: { cloudVoice: false } } as unknown as ModeEris;
    await captureEar(mic().capture, "ko", undefined, voices(host, () => off).ear);
    expect(host.warm).not.toHaveBeenCalled();
  });

  it("asks nothing while endue AI rests for her", async () => {
    const host = cloud({ speech: vi.fn(async () => ({ ok: false, reason: "closed" }) as const) });
    const her = voices(host);
    await her.aloud("안녕하세요.", "ko")?.done;
    await captureEar(mic().capture, "ko", undefined, her.ear);
    expect(host.warm).not.toHaveBeenCalled();
  });

  it("asks nothing when the microphone is refused", async () => {
    const host = cloud();
    const refused: NonNullable<ShellBridge["audio"]["capture"]> = vi.fn(async () => null);
    await captureEar(refused, "ko", undefined, voices(host).ear);
    expect(host.warm).not.toHaveBeenCalled();
  });

  it("is nothing with a shell that cannot warm, or with no endue AI at all", async () => {
    const { warm: _, ...older } = cloud();
    await expect(
      captureEar(mic().capture, "en", undefined, voices(older).ear),
    ).resolves.toBeTruthy();
    await expect(
      captureEar(mic().capture, "en", undefined, voices(undefined).ear),
    ).resolves.toBeTruthy();
  });
});

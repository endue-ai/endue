// The shell bridge's microphone over the core (#311): audio.capture.start and stop as the runtime,
// audio.frame decoded for the listener, and audio.capturing for the chrome's indicator.
import { type BridgeAdapter, BridgeClient, browserStub, StubError } from "@endue-ai/bridge";
import type { ShellBridge } from "@endue-ai/runtime";
import { describe, expect, test, vi } from "vitest";
import { shellBridge } from "./shell-bridge";

const SCOPE = { permission: "audio:capture" };

type Audio = Required<ShellBridge["audio"]>;
type CaptureFrame = Parameters<Parameters<Audio["capture"]>[0]>[0];
type CaptureInForce = Parameters<Parameters<Audio["captures"]>[0]>[0][number];
type MicCapture = Exclude<Awaited<ReturnType<Audio["capture"]>>, string | null>;

/** A capture asked for without words: the microphone, or null. */
const plain = (got: Awaited<ReturnType<Audio["capture"]>> | undefined) =>
  typeof got === "string" ? null : (got ?? null);

function setup() {
  const stub = browserStub({
    "audio.capture.start": () => ({ captureId: "c1" }),
    "audio.capture.stop": () => ({}),
  });
  const adapter: BridgeAdapter = {
    name: "test",
    call: (request, caller) => stub.call(request, caller),
    onEvent: (listener) => stub.onEvent(listener),
  };
  const calls = () => stub.log.map(({ caller, request }) => ({ caller, request }));
  return { stub, bridge: shellBridge(new BridgeClient(adapter)), calls };
}

/** Two LINEAR16 samples, 0x7fff and -0x8000, little-endian, as base64. */
const PCM = btoa(String.fromCharCode(0xff, 0x7f, 0x00, 0x80));

describe("the shell bridge's microphone", () => {
  test("capture goes over the core", async () => {
    const { bridge, calls, stub } = setup();
    const frames: CaptureFrame[] = [];
    const capture = plain(await bridge.audio.capture?.((frame) => frames.push(frame)));
    expect(capture?.captureId).toBe("c1");
    const [start] = calls();
    expect(start?.request).toMatchObject({
      method: "audio.capture.start",
      params: { scope: SCOPE },
    });

    stub.emit({
      event: "audio.frame",
      data: { captureId: "c1", atMs: 20, sampleRate: 16000, pcm: PCM, rmsDb: -3, peakDb: 0 },
    });
    stub.emit({
      event: "audio.frame",
      data: { captureId: "other", atMs: 0, sampleRate: 16000, pcm: PCM, rmsDb: -9, peakDb: -6 },
    });
    expect(frames).toHaveLength(1);
    expect(Array.from(frames[0]?.samples ?? [])).toEqual([32767, -32768]);
    expect(frames[0]).toMatchObject({ atMs: 20, sampleRate: 16000, rmsDb: -3, peakDb: 0 });

    await capture?.stop();
    expect(calls().at(-1)?.request).toMatchObject({
      method: "audio.capture.stop",
      params: { captureId: "c1", scope: SCOPE },
    });
    stub.emit({
      event: "audio.frame",
      data: { captureId: "c1", atMs: 40, sampleRate: 16000, pcm: PCM, rmsDb: -3, peakDb: 0 },
    });
    expect(frames).toHaveLength(1);
  });

  test("a refused capture is null", async () => {
    const stub = browserStub({});
    const adapter: BridgeAdapter = {
      name: "test",
      call: (request, caller) => stub.call(request, caller),
      onEvent: (listener) => stub.onEvent(listener),
    };
    const bridge = shellBridge(new BridgeClient(adapter));
    await expect(bridge.audio.capture?.(() => {})).resolves.toBeNull();
  });

  test("captures() follows audio.capturing and stopCapture stops any one", async () => {
    const { bridge, calls, stub } = setup();
    const seen: Array<readonly CaptureInForce[]> = [];
    const off = bridge.audio.captures?.((list) => seen.push(list));
    stub.emit({
      event: "audio.capturing",
      data: { captures: [{ captureId: "c9", caller: "example.notes" }] },
    });
    expect(seen).toEqual([[], [{ captureId: "c9", caller: "example.notes" }]]);
    await bridge.audio.stopCapture?.("c9");
    expect(calls().at(-1)?.request).toMatchObject({
      method: "audio.capture.stop",
      params: { captureId: "c9", scope: SCOPE },
    });
    off?.();
    stub.emit({ event: "audio.capturing", data: { captures: [] } });
    expect(seen).toHaveLength(2);
  });

  test("an ended capture tells its listener once and hears no more frames", async () => {
    const { bridge, stub } = setup();
    const frames: CaptureFrame[] = [];
    let ended = 0;
    await bridge.audio.capture?.(
      (frame) => frames.push(frame),
      () => {
        ended += 1;
      },
    );
    stub.emit({ event: "audio.ended", data: { captureId: "other", reason: "stopped" } });
    expect(ended).toBe(0);
    stub.emit({ event: "audio.ended", data: { captureId: "c1", reason: "stopped_by_person" } });
    stub.emit({
      event: "audio.frame",
      data: { captureId: "c1", atMs: 0, sampleRate: 16000, pcm: PCM, rmsDb: -3, peakDb: 0 },
    });
    stub.emit({ event: "audio.ended", data: { captureId: "c1", reason: "stopped" } });
    expect(ended).toBe(1);
    expect(frames).toHaveLength(0);
  });

  test("a listener that comes later hears the captures in force at once", () => {
    const { bridge, stub } = setup();
    stub.emit({
      event: "audio.capturing",
      data: { captures: [{ captureId: "c9", caller: "example.notes" }] },
    });
    const seen: Array<readonly CaptureInForce[]> = [];
    bridge.audio.captures?.((list) => seen.push(list));
    expect(seen).toEqual([[{ captureId: "c9", caller: "example.notes" }]]);
  });

  test("the microphone is started and stopped as the runtime", async () => {
    const { bridge, calls } = setup();
    const capture = plain(await bridge.audio.capture?.(() => {}));
    await capture?.stop();
    // No caller named: the adapter's own, the runtime (`desk`), not onboarding's or an app's.
    expect(calls().map((c) => c.caller)).toEqual([undefined, undefined]);
  });

  test("a capture that transcribes hears its own words, then the final ones", async () => {
    const { bridge, calls, stub } = setup();
    const heard: Array<[string, boolean]> = [];
    const capture = await bridge.audio.capture?.(() => {}, undefined, {
      transcribe: { lang: "en" },
      onHeard: (text, final) => heard.push([text, final]),
    });
    expect((capture as MicCapture).captureId).toBe("c1");
    expect(calls()[0]?.request).toMatchObject({
      method: "audio.capture.start",
      params: { scope: SCOPE, transcribe: { lang: "en" } },
    });
    stub.emit({ event: "audio.heard", data: { captureId: "c1", text: "what", final: false } });
    stub.emit({ event: "audio.heard", data: { captureId: "other", text: "no", final: false } });
    stub.emit({ event: "audio.heard", data: { captureId: "c1", text: "what time", final: true } });
    expect(heard).toEqual([
      ["what", false],
      ["what time", true],
    ]);
  });

  test.each(["during", "after"])(
    "keeps just the final transcript %s the stop reply",
    async (when) => {
      const { bridge, stub, calls } = setup();
      const heard = vi.fn();
      const frame = vi.fn();
      const ended = vi.fn();
      const mic = plain(
        await bridge.audio.capture?.(frame, ended, {
          transcribe: { lang: "ko" },
          onHeard: heard,
        }),
      );
      const words = (captureId: string, text: string, final = true) =>
        stub.emit({ event: "audio.heard", data: { captureId, text, final } });
      const stopping = mic?.stop();
      if (when === "after") await stopping;
      words("other", "different task");
      words("c1", "partial", false);
      stub.emit({
        event: "audio.frame",
        data: { captureId: "c1", atMs: 20, sampleRate: 16000, pcm: PCM, rmsDb: -3, peakDb: 0 },
      });
      words("c1", "코덱스 작업을 바꿔");
      words("c1", "duplicate");
      stub.emit({ event: "audio.ended", data: { captureId: "c1", reason: "stopped" } });
      await stopping;
      await mic?.stop();
      expect(heard).toHaveBeenCalledExactlyOnceWith("코덱스 작업을 바꿔", true);
      expect(frame).not.toHaveBeenCalled();
      expect(ended).not.toHaveBeenCalled();
      expect(calls().filter((c) => c.request.method === "audio.capture.stop")).toHaveLength(1);
    },
  );

  test("releases a stopped transcript listener when the final event is lost", async () => {
    vi.useFakeTimers();
    try {
      const { bridge, stub } = setup();
      const onHeard = vi.fn();
      const mic = plain(
        await bridge.audio.capture?.(() => {}, undefined, {
          transcribe: { lang: "ko" },
          onHeard,
        }),
      );
      await mic?.stop();
      vi.advanceTimersByTime(2001);
      stub.emit({ event: "audio.heard", data: { captureId: "c1", text: "stale", final: true } });
      expect(onHeard).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  test("no recogniser is unheard and an OS refusal is speech-refused", async () => {
    for (const [code, answer] of [
      ["unsupported", "unheard"],
      ["forbidden", "speech-refused"],
      ["permission_denied", null],
    ] as const) {
      const stub = browserStub({
        "audio.capture.start": () => {
          throw new StubError(code, "no words here");
        },
      });
      const adapter: BridgeAdapter = {
        name: "test",
        call: (request, caller) => stub.call(request, caller),
        onEvent: (listener) => stub.onEvent(listener),
      };
      const bridge = shellBridge(new BridgeClient(adapter));
      const words = { transcribe: { lang: "ko" } } as const;
      await expect(bridge.audio.capture?.(() => {}, undefined, words)).resolves.toBe(answer);
      // Without words asked for, any refusal is null, as before.
      await expect(bridge.audio.capture?.(() => {})).resolves.toBeNull();
    }
  });
});

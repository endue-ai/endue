// Her voice over the core (#1270, ADR 0610): audio.play and audio.hush as the runtime, audio.played
// handed to each line, and an echo capture asked for and answered.
import { type BridgeAdapter, BridgeClient, browserStub } from "@endue-ai/bridge";
import type { ShellBridge } from "@endue-ai/runtime";
import { describe, expect, test } from "vitest";
import { shellBridge } from "./shell-bridge";

type Out = Required<ShellBridge["audio"]>["out"];
type VoicePlayed = Parameters<Parameters<Out["onPlayed"]>[0]>[0];

function setup() {
  const stub = browserStub({
    "audio.play": () => ({}),
    "audio.hush": () => ({}),
    "audio.capture.start": () => ({ captureId: "c1", echo: true }),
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

describe("her voice through the shell bridge", () => {
  test("maps audio.play, audio.hush and audio.played", async () => {
    const { bridge, calls, stub } = setup();
    const out = bridge.audio.out;
    expect(out).toBeDefined();
    await out?.play("eris-1", Int16Array.of(32767, -32768), 24_000, true, "네, 지금 열게요.");
    await out?.hush();
    const [play, hush] = calls();
    expect(play?.caller).toBeUndefined();
    expect(play?.request).toMatchObject({
      method: "audio.play",
      params: {
        line: "eris-1",
        pcm: btoa(String.fromCharCode(0xff, 0x7f, 0x00, 0x80)),
        sampleRate: 24_000,
        last: true,
        text: "네, 지금 열게요.",
      },
    });
    expect(hush?.request).toMatchObject({ method: "audio.hush", params: {} });

    // Each line's end, with the words that cut her for a cut.
    const ended: VoicePlayed[] = [];
    const off = out?.onPlayed((played) => ended.push(played));
    stub.emit({ event: "audio.played", data: { line: "eris-1", reason: "done" } });
    stub.emit({
      event: "audio.played",
      data: { line: "eris-2", reason: "cut", heard: "잠깐", captureId: "c1" },
    });
    expect(ended).toEqual([
      { line: "eris-1", reason: "done" },
      { line: "eris-2", reason: "cut", heard: "잠깐" },
    ]);
    off?.();
    stub.emit({ event: "audio.played", data: { line: "eris-3", reason: "hushed" } });
    expect(ended).toHaveLength(2);
  });

  test("an echo capture is asked for, and says whether her voice is taken out", async () => {
    const { bridge, calls } = setup();
    const mic = await bridge.audio.capture?.(() => {}, undefined, {
      transcribe: { lang: "ko" },
      echo: true,
    });
    expect(typeof mic === "object" && mic?.echo).toBe(true);
    expect(calls()[0]?.request).toMatchObject({
      method: "audio.capture.start",
      params: { transcribe: { lang: "ko" }, echo: true },
    });
    const plain = await bridge.audio.capture?.(() => {});
    expect(calls()[1]?.request).not.toHaveProperty("params.echo");
    expect(typeof plain === "object" && plain?.captureId).toBe("c1");
  });
});

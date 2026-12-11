// The shell bridge's wake word over the core (#1120, ADR 0503): a capture with wakeWord under the
// wake-word scope, audio.wake handed to its listener before the line's frames and words, an
// unlearned name said as such, and audio.wake.learn and audio.wake.forget as the runtime.
import { type BridgeAdapter, BridgeClient, browserStub, StubError } from "@endue-ai/bridge";
import type { ShellBridge } from "@endue-ai/runtime";
import { describe, expect, test } from "vitest";
import { shellBridge } from "./shell-bridge";

const WAKE = { permission: "audio:capture", wakeWord: true };

type Audio = Required<ShellBridge["audio"]>;
type MicCapture = Exclude<Awaited<ReturnType<Audio["capture"]>>, string | null>;

function setup(start: () => unknown = () => ({ captureId: "w1" })) {
  const stub = browserStub({
    "audio.capture.start": start,
    "audio.capture.stop": () => ({}),
    "audio.wake.learn": () => ({ sayings: 2 }),
    "audio.wake.forget": () => ({}),
  });
  const adapter: BridgeAdapter = {
    name: "test",
    call: (request, caller) => stub.call(request, caller),
    onEvent: (listener) => stub.onEvent(listener),
  };
  const requests = () => stub.log.map(({ request }) => request);
  return { stub, bridge: shellBridge(new BridgeClient(adapter)), requests };
}

describe("the shell bridge's wake word", () => {
  test("a wake capture listens under the wake-word scope and hands over the wake", async () => {
    const { bridge, stub, requests } = setup();
    const woke: number[] = [];
    const heard: string[] = [];
    const got = await bridge.audio.capture?.(
      () => {},
      undefined,
      {
        wakeWord: true,
        transcribe: { lang: "en" },
        onWake: (confidence) => woke.push(confidence),
        onHeard: (text) => heard.push(text),
      },
    );
    const capture = got as MicCapture;
    expect(capture.captureId).toBe("w1");
    expect(requests()[0]).toMatchObject({
      method: "audio.capture.start",
      params: { scope: WAKE, wakeWord: true, transcribe: { lang: "en" } },
    });
    stub.emit({
      event: "audio.wake",
      data: { captureId: "other", word: "learned", confidence: 0.9, atMs: 10 },
    });
    stub.emit({
      event: "audio.wake",
      data: { captureId: "w1", word: "learned", confidence: 0.7, atMs: 1200 },
    });
    stub.emit({ event: "audio.heard", data: { captureId: "w1", text: "open", final: false } });
    expect(woke).toEqual([0.7]);
    expect(heard).toEqual(["open"]);
    await capture.stop();
  });

  test("a wake capture with no saying learned is unlearned", async () => {
    const { bridge } = setup(() => {
      throw new StubError("not_found", "no wake word learned");
    });
    const got = await bridge.audio.capture?.(() => {}, undefined, { wakeWord: true });
    expect(got).toBe("unlearned");
  });

  test("learning and forgetting her name go over the core as the runtime", async () => {
    const { bridge, requests } = setup();
    const sayings = await bridge.audio.wake?.learn(Int16Array.from([32767, -32768]));
    expect(sayings).toBe(2);
    await bridge.audio.wake?.forget();
    const [learn, forget] = requests();
    expect(learn).toMatchObject({
      method: "audio.wake.learn",
      params: { scope: WAKE, pcm: btoa(String.fromCharCode(0xff, 0x7f, 0x00, 0x80)) },
    });
    expect(forget).toMatchObject({ method: "audio.wake.forget", params: { scope: WAKE } });
  });

  test("the wake-word scope is asked for as mic.wake", async () => {
    const stub = browserStub({ "perm.request": () => ({ granted: true }) });
    const adapter: BridgeAdapter = {
      name: "test",
      call: (request, caller) => stub.call(request, caller),
      onEvent: (listener) => stub.onEvent(listener),
    };
    const bridge = shellBridge(new BridgeClient(adapter));
    expect(await bridge.perm.request("mic.wake")).toBe(true);
    expect(stub.log[0]?.request).toMatchObject({
      method: "perm.request",
      params: { permission: WAKE },
    });
  });
});

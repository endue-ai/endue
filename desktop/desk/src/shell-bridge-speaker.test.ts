// The shell bridge's voice print (#1284, ADR 0613): audio.speaker.learn/check/forget on the core
// under the microphone's scope with the line as base64 LINEAR16, and the speaker model's download
// on the shell's private `eris_voice` command with `model: "speaker"`.
import { type BridgeAdapter, BridgeClient, browserStub } from "@endue-ai/bridge";
import { describe, expect, test, vi } from "vitest";
import { MIC, nativeSpeakerModel, voicePrint } from "./shell-bridge-speaker";

function setup() {
  const stub = browserStub({
    "audio.speaker.learn": () => ({ sayings: 2 }),
    "audio.speaker.check": () => ({ same: true, score: 0.61 }),
    "audio.speaker.forget": () => ({}),
  });
  const adapter: BridgeAdapter = {
    name: "test",
    call: (request, caller) => stub.call(request, caller),
    onEvent: (listener) => stub.onEvent(listener),
  };
  const requests = () => stub.log.map(({ request }) => request);
  return { print: voicePrint(new BridgeClient(adapter)), requests };
}

describe("the shell bridge's voice print", () => {
  test("learns, checks and forgets through the core under the microphone's scope", async () => {
    const { print, requests } = setup();
    const line = Int16Array.from([0, 1, 2]);
    await expect(print.learn(line)).resolves.toBe(2);
    await expect(print.check(line)).resolves.toEqual({ same: true, score: 0.61 });
    await print.forget();
    expect(requests().map((r) => r.method)).toEqual([
      "audio.speaker.learn",
      "audio.speaker.check",
      "audio.speaker.forget",
    ]);
    expect(requests()[0]).toMatchObject({ params: { pcm: "AAABAAIA", scope: MIC } });
    expect(requests()[1]).toMatchObject({ params: { pcm: "AAABAAIA", scope: MIC } });
    expect(requests()[2]).toMatchObject({ params: { scope: MIC } });
  });

  test("the model's download goes over the shell's private command", async () => {
    const invoke = vi.fn(async () => ({ phase: "idle" }) as never);
    const host = nativeSpeakerModel(invoke);
    await host.status();
    await host.choose("abc", true);
    await host.retry();
    await host.remove();
    expect(invoke.mock.calls).toEqual([
      ["eris_voice", { model: "speaker", action: "status" }],
      ["eris_voice", { model: "speaker", action: "choose", version: "abc", local: true }],
      ["eris_voice", { model: "speaker", action: "retry" }],
      ["eris_voice", { model: "speaker", action: "remove" }],
    ]);
  });
});

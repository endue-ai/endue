// The shell bridge's line-end model (ADR 0880): audio.turn.check on the core under the
// microphone's scope with the line as base64 LINEAR16; and the downloads of the models the desk
// takes on its own, this one and memory's (ADR 0994), on the shell's private `eris_voice` command.
import { type BridgeAdapter, BridgeClient, browserStub } from "@endue-ai/bridge";
import { describe, expect, test, vi } from "vitest";
import { MIC } from "./shell-bridge-speaker";
import { keptModel, lineEndEar } from "./shell-bridge-turn";

describe("the shell bridge's line-end model", () => {
  test("hears a line through the core under the microphone's scope", async () => {
    const stub = browserStub({ "audio.turn.check": () => ({ ended: 0.97 }) });
    const adapter: BridgeAdapter = {
      name: "test",
      call: (request, caller) => stub.call(request, caller),
      onEvent: (listener) => stub.onEvent(listener),
    };
    const ear = lineEndEar(new BridgeClient(adapter));
    await expect(ear.check(Int16Array.from([0, 1, 2]))).resolves.toBe(0.97);
    expect(stub.log.map(({ request }) => request)).toMatchObject([
      { method: "audio.turn.check", params: { pcm: "AAABAAIA", scope: MIC } },
    ]);
  });

  test.each(["turn", "meaning"] as const)(
    "the %s model's download goes over the shell's private command, by its own name",
    async (model) => {
      const invoke = vi.fn(async () => ({ phase: "idle", notice: "MIT" }) as never);
      const host = keptModel(model, invoke);
      await expect(host.status()).resolves.toMatchObject({ notice: "MIT" });
      await host.choose("abc", true);
      await host.retry();
      await host.remove();
      await host.keep();
      expect(invoke.mock.calls).toEqual([
        ["eris_voice", { model, action: "status" }],
        ["eris_voice", { model, action: "choose", version: "abc", local: true }],
        ["eris_voice", { model, action: "retry" }],
        ["eris_voice", { model, action: "remove" }],
        ["eris_voice", { model, action: "keep" }],
      ]);
    },
  );
});

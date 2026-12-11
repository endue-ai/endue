import { expect, it, vi } from "vitest";
import { nativeHearing } from "./eris-hearing";

it("sends each of the hearing model's actions to the shell's eris_voice command", async () => {
  const status = { version: "v", ask: false, local: true, phase: "ready", size: 1, received: 1 };
  const invoke = vi.fn(async () => status);
  const hearing = nativeHearing(invoke as never);
  await expect(hearing.status()).resolves.toEqual(status);
  await hearing.choose("v", true);
  await hearing.choose("v", false);
  await hearing.later();
  await hearing.retry();
  await hearing.remove();
  expect(invoke.mock.calls).toEqual([
    ["eris_voice", { model: "hearing", action: "status" }],
    ["eris_voice", { model: "hearing", action: "choose", version: "v", local: true }],
    ["eris_voice", { model: "hearing", action: "choose", version: "v", local: false }],
    ["eris_voice", { model: "hearing", action: "later" }],
    ["eris_voice", { model: "hearing", action: "retry" }],
    ["eris_voice", { model: "hearing", action: "remove" }],
  ]);
});

it("a shell that refuses answers a refusal, which the runtime treats as no question", async () => {
  const hearing = nativeHearing(async () => {
    throw Error("this page may not use the command eris_voice");
  });
  await expect(hearing.status()).rejects.toThrow(/eris_voice/u);
});

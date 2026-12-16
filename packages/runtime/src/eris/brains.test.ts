// Eris's brains in words (ADR 0712): roles, connections, only this computer and going back
// become what they name; a line that holds a key never reaches a brain and opens Settings › Brain.
import { describe, expect, it } from "vitest";
import { brainAskOf, brainValueOf, keyIn, refuseKey } from "./brains";

const connections = [
  { id: "lab", name: "LM Studio", onThisComputer: true },
  { id: "router", name: "OpenRouter", onThisComputer: false },
];

describe("Eris's brains in words", () => {
  it("understands roles, connections, local-only and going back", () => {
    expect(brainAskOf("do the tool work with LM Studio", connections)).toEqual({
      kind: "role",
      role: "work",
      brain: "connection:lab",
    });
    expect(brainAskOf("도구 작업은 LM Studio로 해", connections)).toEqual({
      kind: "role",
      role: "work",
      brain: "connection:lab",
    });
    expect(brainAskOf("talk with OpenRouter", connections)).toEqual({
      kind: "role",
      role: "talk",
      brain: "connection:router",
    });
    expect(brainAskOf("connection:lab", connections)).toEqual({
      kind: "role",
      role: "talk",
      brain: "connection:lab",
    });
    expect(brainAskOf("only on this computer", connections)).toEqual({
      kind: "local-only",
      on: true,
    });
    expect(brainAskOf("다 이 컴퓨터에서만 해", connections)).toEqual({
      kind: "local-only",
      on: true,
    });
    expect(brainAskOf("not only on this computer", connections)).toEqual({
      kind: "local-only",
      on: false,
    });
    expect(brainAskOf("put the previous model back", connections)).toEqual({ kind: "back" });
    expect(brainAskOf("이전 두뇌로 되돌려", connections)).toEqual({ kind: "back" });
    // What the model choice already handles is left to it.
    expect(brainAskOf("sonnet", connections)).toBeUndefined();
    expect(brainAskOf("use qwen2.5 locally", connections)).toBeUndefined();
    expect(brainValueOf("Claude Code", connections)).toBe("claude");
    expect(brainValueOf("openrouter", connections)).toBe("connection:router");
    expect(brainValueOf("connection:lab", connections)).toBe("connection:lab");
    expect(brainValueOf("gpt", connections)).toBeUndefined();
  });

  it("refuses a key in words and opens the section", async () => {
    const opened: unknown[] = [];
    const open = (command: string, args: unknown) => opened.push([command, args]);
    expect(keyIn("my key is sk-or-v1-0123456789abcdef0123")).toBe(true);
    expect(keyIn("키: abcdefghijklmnopqrstuvwxyz0123")).toBe(true);
    expect(keyIn("gsk_ABCDEFGHIJKLMNOPQRSTUVWX")).toBe(true);
    expect(keyIn("switch to sonnet")).toBe(false);
    expect(keyIn("what is a key?")).toBe(false);
    expect(brainAskOf("use this key sk-ant-0123456789abcdef0123", connections)).toEqual({
      kind: "key",
    });
    const said = refuseKey("OpenRouter key sk-or-v1-0123456789abcdef0123", "ko", open);
    expect(await said).toBe(
      "키는 말로 받지 않아요. 설정 › 두뇌에 넣어 주세요. 거기서 키체인에 보관돼요.",
    );
    await Promise.resolve();
    expect(opened).toEqual([["desk.settings.open", { section: "brain" }]]);
    expect(refuseKey("switch to sonnet", "en", open)).toBeUndefined();
  });
});

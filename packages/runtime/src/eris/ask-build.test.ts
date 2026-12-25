// What Eris asks before a build (ADR 0952): the agent her tool will pick, the app's name, that it
// uses the person's usage, may take a while and may try again twice, the summary, and the whole
// prompt as the question's whole text; also from a call whose text was cut short.
import type { PermApprovalData } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { buildAsked } from "./ask-build";

const ready = [
  { id: "claude", name: "Claude Code", program: "/bin/claude", home: "/h/.claude" },
] as never[];

const held = (text: string, truncated = false): PermApprovalData =>
  ({
    approvalId: "a1",
    caller: "agent:eris",
    action: "cmd.invoke",
    target: "desk.eris.app.build",
    preview: { kind: "args", text, ...(truncated ? { truncated: true } : {}) },
  }) as never;

describe("the question before a build", () => {
  it("names the agent, the app, the cost and the retries, with the summary and the whole prompt", () => {
    const text = JSON.stringify({
      name: "Weather",
      summary: "A weather app for Seoul.",
      prompt: "Build a weather app.\nShow the week ahead.",
    });
    const asked = buildAsked("en", held(text), ready);
    expect(asked).toEqual({
      said: {
        what: "hand Weather to Claude Code to build in a folder of its own (it uses your Claude Code usage, may take a while, and may try again up to twice)",
        target: "A weather app for Seoul",
      },
      prompt: "Build a weather app.\nShow the week ahead.",
    });
    const ko = buildAsked("ko", held(text), ready);
    expect(ko?.said.what).toBe(
      "Weather 만들기를 Claude Code에게 맡기기(별도 폴더에서 만들고, Claude Code 사용량을 쓰며, 시간이 걸릴 수 있고, 최대 두 번 다시 시도해요)",
    );
  });

  it("says a coding agent when none is ready, and reads a text cut short", () => {
    const cut =
      '{"agent":"codex","name":"날씨","summary":"서울 날씨 앱","prompt":"날씨 앱을 만들어';
    const asked = buildAsked("en", held(cut, true), []);
    expect(asked?.said.what).toContain("to a coding agent to build");
    expect(asked?.said.target).toBe("서울 날씨 앱");
    expect(asked?.prompt).toBe("날씨 앱을 만들어");
  });

  it("is nothing for any other call", () => {
    const other = { ...held("{}"), target: "desk.eris.app.make" } as PermApprovalData;
    expect(buildAsked("en", other, ready)).toBeUndefined();
  });
});

import { describe, expect, it } from "vitest";
import type { LocalAsk } from "../bridge/types";
import { translationAsk } from "./local-translation";

const prompt = "파란색을 영어로 번역하기";
const ask: LocalAsk = { agent: "codex", prompt, access: "read-only" };

describe("Eris delegating a standalone word for translation", () => {
  it.each([
    prompt,
    "파란색 영어로 번역하기",
    "바다를 일본어로 번역해 줘.",
    "Translate sunshine into Korean",
  ])("requests a brief, tool-free answer to %s", (line) => {
    const result = translationAsk({ ...ask, prompt: line, invocationId: "invoke-1" });
    expect(result).toMatchObject({ effort: "low", access: "read-only", invocationId: "invoke-1" });
    expect(result.prompt).toContain(line);
    expect(result.prompt).toContain("Do not use tools");
    expect(result.prompt).toContain("Do not translate the instruction");
  });

  it.each([
    { agent: "claude" },
    { sessionId: "continue" },
    { access: "agent" },
    { images: ["pic"] },
    { model: "chosen" },
    { effort: "high" },
    { prompt: "파일을 영어로 번역하기" },
    { prompt: "README.md를 영어로 번역해" },
    { prompt: "파란색을 영어로 번역하고 이유도 설명해" },
    { prompt: "Translate this file into Korean" },
    { prompt: "Translate green to Spanish and explain" },
    { prompt: "Fix the parser\n\nTranslate green to Spanish" },
  ] as Partial<LocalAsk>[])("preserves other requests and explicit choices %j", (extra) => {
    const task = { ...ask, ...extra };
    expect(translationAsk(task)).toEqual(task);
  });
});

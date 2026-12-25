// "나에 대해 뭘 알아?", answered on the desk by counts, with the page opened (ADR 0667, #1320).
import { describe, expect, it, vi } from "vitest";
import { aboutMeLine, answerAboutMe, answerOnHerOwn, asksAboutMe } from "./answer";
import { fakeDesk } from "./fixtures";
import { mountKeeps, PAGE } from "./mount";

function mounted() {
  const d = fakeDesk();
  const run = vi.fn(async () => undefined);
  const commands = { define: vi.fn(() => () => {}), run };
  const ctx = { ...d.ctx, runtime: { ...d.ctx.runtime, commands } };
  const off = mountKeeps(ctx as never, d.core);
  return { d, ctx, run, off };
}

describe("what she knows about the person", () => {
  it("hears the question in the desk's six languages, and nothing else", () => {
    for (const line of [
      "나에 대해 뭘 알아?",
      "나에 대해 뭘 기억하고 있어?",
      "What do you know about me?",
      "私について何を知ってる？",
      "你知道我什么？",
      "Qu'est-ce que tu sais de moi ?",
      "Was weißt du über mich?",
    ])
      expect(asksAboutMe(line), line).toBe(true);
    for (const line of ["오늘 어땠어?", "메일 확인해줘", "what do you know"])
      expect(asksAboutMe(line), line).toBe(false);
  });

  it("names up to three stores by count in at most two sentences, and no fact", () => {
    const line = aboutMeLine("ko", [
      { id: "facts", count: 12 },
      { id: "conversations", count: 30 },
      { id: "episodes", count: 0 },
      { id: "delegations", count: 4 },
      { id: "phones", count: 1 },
    ]);
    expect(line).toContain("사실 12개");
    expect(line).toContain("대화 30개");
    expect(line).toContain("맡긴 일 4개");
    expect(line).not.toContain("폰");
    expect(line.split(/[.!?]\s/).length).toBeLessThanOrEqual(2);
    expect(aboutMeLine("en", [])).toContain("almost nothing");
  });

  it("answers on a desk that mounted its keeps, and opens What Eris keeps", async () => {
    const { ctx, run, off } = mounted();
    expect(answerAboutMe(ctx, "메일 확인해줘")).toBeUndefined();
    const said = await answerAboutMe(ctx, "나에 대해 뭘 알아?");
    expect(said).toContain("사실 3개");
    expect(said).toContain("대화 2개");
    expect(run).toHaveBeenCalledWith("desk.settings.open", PAGE);
    off();
    expect(answerAboutMe(ctx, "나에 대해 뭘 알아?")).toBeUndefined();
  });

  it("is one of the lines about Eris herself, with how she did", async () => {
    const { ctx, off } = mounted();
    expect(await answerOnHerOwn(ctx, "나에 대해 뭘 알아?")).toContain("사실 3개");
    expect(typeof (await answerOnHerOwn(ctx, "오늘 어땠어?"))).toBe("string");
    expect(answerOnHerOwn(ctx, "메일 확인해줘")).toBeUndefined();
    off();
  });
});

/**
 * An ear past a cut-in's words still says how its line's final words compared with what stood
 * (ADR 0878).
 */
import { describe, expect, test } from "vitest";
import { past } from "./barge";
import type { Ear } from "./talk-types";

const ear = (final?: () => "same" | "changed" | undefined): Ear => ({
  live: true,
  words: true,
  bands: () => [0, 0, 0, 0, 0, 0, 0, 0, 0],
  interim: () => "잠깐 내일 일정 알려줘",
  close: async () => "잠깐 내일 일정 알려줘",
  ...(final ? { final } : {}),
});

describe("an ear past a cut-in's words", () => {
  test("says how the final words compared, once they came", async () => {
    let final: "same" | "changed" | undefined;
    const cut = past(
      ear(() => final),
      "잠깐",
    );
    expect(await cut.close()).toBe("내일 일정 알려줘");
    expect(cut.final?.()).toBeUndefined();
    final = "same";
    expect(cut.final?.()).toBe("same");
  });

  test("an ear that cannot tell gives no way to ask", () => {
    expect(past(ear(), "잠깐").final).toBeUndefined();
  });
});

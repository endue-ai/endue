// "이런 건 말하지 마" right after an item quiets its kind (ADR 0629, #1310).
import { describe, expect, it } from "vitest";
import { quietKeyOf, quietOf } from "./quiet";
import type { FeedItem } from "./types";

const item = (source: FeedItem["source"], kind?: string): FeedItem => ({
  key: `${source}:1`,
  source,
  ...(kind ? { kind } : {}),
  importance: "high",
  line: "…",
  at: 0,
});

describe("quieting a kind", () => {
  it("the quieting words in six languages, and nothing else", () => {
    for (const line of [
      "이런 건 말하지 마",
      "이런 거 알려주지 마.",
      "이건 말 안 해도 돼",
      "don't tell me about these",
      "Stop telling me about this!",
      "こういうのは言わないで",
      "这种别告诉我",
      "ne me parle plus de ça",
      "Sag mir so etwas nicht mehr",
    ])
      expect(quietOf(line), line).toBe(true);
    for (const line of ["메일 열어줘", "말해줘", "tell me more", "응", "아니", "이런 건 좋아"])
      expect(quietOf(line), line).toBe(false);
  });

  it("a kind is its source, or its source and kind where a source has more than one", () => {
    expect(quietKeyOf(item("mail", "important"))).toBe("mail");
    expect(quietKeyOf(item("calendar", "meeting"))).toBe("calendar");
    expect(quietKeyOf(item("system", "battery"))).toBe("system:battery");
    expect(quietKeyOf(item("system", "disk"))).toBe("system:disk");
    expect(quietKeyOf(item("pace", "night"))).toBe("pace:night");
    expect(quietKeyOf(item("fleet", "notice"))).toBe("fleet");
  });
});

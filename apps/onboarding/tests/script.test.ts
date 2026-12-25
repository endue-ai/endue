import { describe, expect, it } from "vitest";
import { GREETING, greetingWords, MIC, PLAIN, SAY, spread, TIMES } from "../ui/script.js";
import { t } from "../ui/words.js";
import { useWords } from "./words";

useWords("en");

describe("what Eris says", () => {
  // #161 finding 19: "Morning, Dana." at 13:40.
  it("greets a returning person by the hour", () => {
    expect(SAY.welcome(5, "Ada")).toBe("Morning, Ada.");
    expect(SAY.welcome(11, "Ada")).toBe("Morning, Ada.");
    expect(SAY.welcome(12, "Ada")).toBe("Afternoon, Ada.");
    expect(SAY.welcome(13, "Ada")).toBe("Afternoon, Ada.");
    expect(SAY.welcome(18, "Ada")).toBe("Evening, Ada.");
    expect(SAY.welcome(4, null)).toBe("Evening.");
  });

  // #161 finding 9: she asks, and the person answers.
  it("puts the microphone question to the person in words", () => {
    expect({ allow: MIC.allow, notNow: MIC.notNow, waiting: MIC.waiting }).toEqual({
      allow: "Use my microphone",
      notNow: "Not now",
      waiting: "Waiting for your approval",
    });
  });

  it("tells the person what a card lets Eris read and that the tour shows samples, without a developer's words", () => {
    expect(t("source.note")).toBe(
      "What you choose is what Eris reads on your desk. This tour shows sample data.",
    );
    expect(t("source.note")).not.toMatch(/connector|picker|permission|grant/i);
  });

  it("greets in three lines, her name's letters in gold, then asks for the microphone at once", () => {
    expect(GREETING.map((line) => line.id)).toEqual([
      "greeting.hello",
      "greeting.name",
      "greeting.desk",
    ]);
    for (const [line, next] of GREETING.map((line, i) => [line, GREETING[i + 1]] as const)) {
      expect(line.out).toBeGreaterThan(line.at);
      if (next) expect(next.at).toBeGreaterThanOrEqual(line.out);
    }
    expect(TIMES.microphone).toBeGreaterThanOrEqual(GREETING[2]?.out ?? 0);
    const hello = greetingWords(GREETING[0]);
    expect(hello.filter((word) => word.gold).map((word) => word.t)).toEqual([
      "E.",
      "R.",
      "I.",
      "S.",
    ]);
    // "Endue's Ridiculously Impressive Secretary." shows E, R, I and S first.
    const name = greetingWords(GREETING[1]);
    expect(name.slice(0, 4).every((word) => word.cap === GREETING[1]?.at)).toBe(true);
    expect(SAY.microphone).toBe("I'd rather talk than type. May I use your microphone?");
  });

  it("spreads a line's words in order over its time", () => {
    const words = spread("one two three", 1000, 900);
    expect(words.map((word) => word.at)).toEqual([1000, 1277, 1554]);
    expect(words.some((word) => word.gold || word.cap)).toBe(false);
  });

  it("asks nobody's name: the line before sign-in names no one, and what she says with a name or a time is recorded without it", () => {
    expect(SAY.yours).toBe("Let's make this desk yours.");
    expect(Object.keys(SAY)).not.toContain("ask");
    expect(Object.keys(SAY)).not.toContain("nice");
    expect(SAY.saved("Morning")).toContain("Morning");
    expect(PLAIN.saved).not.toContain("Morning");
  });

  it("speaks Korean when the desk does", () => {
    useWords("ko");
    try {
      expect(SAY.yours).toBe("이제 데스크를 꾸며 볼게요.");
      expect(SAY.welcome(9, "지우")).toBe("좋은 아침이에요, 지우 님.");
      expect(MIC.allow).toBe("마이크 켜기");
      const hello = greetingWords(GREETING[0]);
      expect(hello.filter((word) => word.gold).map((word) => word.t)).toEqual([
        "E.",
        "R.",
        "I.",
        "S.",
      ]);
    } finally {
      useWords("en");
    }
  });
});

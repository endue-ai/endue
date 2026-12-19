// The words of skills (ADR 0833): "watch this", "done" and "never mind" in the desk's six
// languages, only as whole lines; and a step on the computer said by its app and element's name.
import { describe, expect, it } from "vitest";
import type { ActStep } from "./protocols";
import { actText, watchWordOf } from "./skill-words";

describe("the lines about watching", () => {
  it("starts on watch this in every language, with or without a request's ending", () => {
    for (const line of [
      "Watch this",
      "watch this, please",
      "이거 봐",
      "잘 봐!",
      "見てて",
      "看着",
      "Regarde ça",
      "Schau zu.",
    ])
      expect(watchWordOf(line), line).toBe("watch");
  });

  it("ends on done or never mind, and is nothing as part of a longer line", () => {
    for (const line of ["done", "Done.", "다 했어", "できた", "好了", "fini", "Fertig!"])
      expect(watchWordOf(line), line).toBe("done");
    for (const line of ["never mind", "그만 봐", "算了", "laisse tomber", "abbrechen"])
      expect(watchWordOf(line), line).toBe("cancel");
    for (const line of ["watch this video for me", "is the report done", "", "open Numbers"])
      expect(watchWordOf(line), line).toBeUndefined();
  });
});

describe("a step in words", () => {
  const step = (more: Partial<ActStep>): ActStep => ({
    kind: "act",
    act: "press",
    app: "com.apple.Numbers",
    name: "Numbers",
    ...more,
  });

  it("names the app and the element, never a point", () => {
    expect(actText(step({ act: "open" }), "en")).toBe("Open Numbers");
    expect(actText(step({ role: "AXButton", title: "Export" }), "en")).toBe(
      "Press “Export” in Numbers",
    );
    expect(actText(step({ role: "AXButton" }), "en")).toBe("Press “Button” in Numbers");
    expect(actText(step({ act: "keys", keys: ["cmd+s"] }), "en")).toBe("Press cmd+s in Numbers");
    expect(actText(step({ act: "set", title: "Week", value: "W51" }), "en")).toBe(
      "Put “W51” in “Week” in Numbers",
    );
    expect(actText(step({ act: "set", title: "Week", value: "W51", blank: "Week" }), "ko")).toBe(
      "Numbers의 “Week”에 “‹Week›” 넣기",
    );
  });
});

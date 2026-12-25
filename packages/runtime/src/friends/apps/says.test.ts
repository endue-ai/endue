import { expect, it } from "vitest";
import { opens } from "./says";

it("reads a yes in the question's own words, in the desk's language and in English", () => {
  for (const line of ["열어", "열어 줘", "응 열어 봐", "그래, 지금 열어 줘요.", "open it"])
    expect(opens(line, "ko"), line).toBe("yes");
  expect(opens("開いてください", "ja")).toBe("yes");
  expect(opens("打开吧", "zh")).toBe("yes");
  expect(opens("Oui, ouvre-la", "fr")).toBe("yes");
  expect(opens("Ja, bitte öffnen", "de")).toBe("yes");
});

it("a not in it is a no, and other words are not its to read", () => {
  for (const line of ["열지 마", "안 열래", "don't open it"])
    expect(opens(line, "ko"), line).toBe("no");
  expect(opens("nicht öffnen", "de")).toBe("no");
  for (const line of ["", "메일 열어서 요약해 줘", "응", "창문 열어 놓고 왔나", "가".repeat(40)])
    expect(opens(line, "ko"), line).toBeUndefined();
});

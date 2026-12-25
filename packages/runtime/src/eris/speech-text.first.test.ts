// Her reply's first sentence, when it is long, is asked for in two pieces cut where a clause ends,
// so her first sound waits for a shorter clip (ADR 0515). The limits are time to say, so they hold
// in every language; a cut that would read differently leaves the sentence whole.
import { LANGUAGES } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { msPerChar } from "./mouth";
import { FIRST_PIECE_MS, firstParts, LEAST_PIECE_MS } from "./speech-text";

describe("her reply's first sentence", () => {
  it("goes in two pieces when it is long and a clause ends early enough", () => {
    expect(
      firstParts(
        "The build finished, but two tests failed, so I opened the log and marked the failing lines for you.",
        "en",
      ),
    ).toEqual([
      "The build finished, but two tests failed,",
      "so I opened the log and marked the failing lines for you.",
    ]);
    expect(
      firstParts("빌드는 끝났지만 테스트 두 개가 실패해서, 로그를 열어 표시해 두었어요.", "ko"),
    ).toEqual(["빌드는 끝났지만 테스트 두 개가 실패해서,", "로그를 열어 표시해 두었어요."]);
  });

  it("goes whole when it is short", () => {
    expect(firstParts("내일은 아홉 시에 회의가 있어요.", "ko")).toEqual([
      "내일은 아홉 시에 회의가 있어요.",
    ]);
  });

  it("measures the limits in time to say, so each language cuts as long a piece as the others", () => {
    for (const lang of LANGUAGES) {
      const per = msPerChar(lang);
      const piece = Math.floor(FIRST_PIECE_MS / per);
      const head = `${"가".repeat(piece - 1)},`;
      const rest = `${"나".repeat(Math.ceil(LEAST_PIECE_MS / per))}.`;
      // Korean letters stand for any language's: only the counts matter here.
      expect(firstParts(`${head} ${rest}`, lang), lang).toEqual([head, rest]);
      const late = `${"가".repeat(piece)}, ${rest}`;
      expect(firstParts(late, lang), lang).toEqual([late]);
    }
  });

  it("is not cut in a link, an address or code, which read as one", () => {
    // The one clause end early enough is inside the address: the sentence goes whole.
    const link = "내일 일정은 [캘린더](https://calendar.example.com/a/b) 에 있고, 확인해 보세요.";
    expect(firstParts(link, "ko")).toEqual([link]);
    // The commas in the code would read apart from it: the cut goes after the code.
    const code =
      "Run `make build, test, lint` in the project folder, then open the report it writes.";
    expect(firstParts(code, "en")).toEqual([
      "Run `make build, test, lint` in the project folder,",
      "then open the report it writes.",
    ]);
  });

  it("is cut inside a code block, which is not read, as it stands", () => {
    const line = "let total = items.length, kept = items.filter(Boolean), dropped = total - kept;";
    expect(firstParts(line, "en", true).join(" ")).toBe(line);
  });
});

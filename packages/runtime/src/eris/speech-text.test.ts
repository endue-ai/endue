// What her voice reads of a sentence: the marks a screen needs and a voice should not read go,
// code is not read, an address is read as its site, and units and ranges are read as words of
// the language. The soul text keeps all of it; only the voice reads this.
import type { Language } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { readAloud } from "./speech-text";

const read = (text: string, lang: Language = "ko") => readAloud(text, lang).text;

describe("what her voice reads", () => {
  it.each([
    ["**중요한** 일정이 있어요.", "중요한 일정이 있어요."],
    ["**Desk**는 지금 켜져 있어요.", "Desk는 지금 켜져 있어요."],
    ["*조금* 늦어요.", "조금 늦어요."],
    ["~~취소~~ 다시 잡았어요.", "취소 다시 잡았어요."],
    ["__회의__ 전에 볼게요.", "회의 전에 볼게요."],
    ["## 오늘 할 일", "오늘 할 일"],
    ["목록: - 하나 * 둘 • 셋", "목록: - 하나 둘 셋"],
    ["> 인용한 말이에요.", "인용한 말이에요."],
    ["[문서](https://docs.example.com/a/b) 를 열었어요.", "문서 를 열었어요."],
    ["자세한 건 https://www.example.com/path?q=1 에 있어요.", "자세한 건 example.com 에 있어요."],
    ["회의 끝 🎉", "회의 끝"],
    ["See https://www.example.org/weather?q=seoul.", "See example.org."],
    ["주소는 https://example.com, 맞아요.", "주소는 example.com, 맞아요."],
    ["빌드 → 배포 순서예요.", "빌드, 배포 순서예요."],
  ])("%s", (text, said) => {
    expect(read(text)).toBe(said);
  });

  it("keeps a name with underscores as it is", () => {
    expect(read("my_project_name 폴더를 열었어요.")).toBe("my_project_name 폴더를 열었어요.");
  });

  it("reads short inline code and skips what looks like code", () => {
    expect(read("`just check` 를 돌렸어요.")).toBe("just check 를 돌렸어요.");
    expect(read("`const x = f(1);` 로 고쳤어요.")).toBe("로 고쳤어요.");
    expect(read("`/home/a/b.txt` 파일이에요.")).toBe("b.txt 파일이에요.");
    expect(read("`dist/` 에 결과가 생겨요.")).toBe("dist 에 결과가 생겨요.");
  });

  it("does not read a code block, across sentences until it closes", () => {
    const one = readAloud("이렇게 고쳤어요. ```ts const a = 1.", "ko");
    expect(one).toEqual({ text: "이렇게 고쳤어요.", fenced: true });
    const two = readAloud("return a; ``` 다 됐어요.", "ko", one.fenced);
    expect(two).toEqual({ text: "다 됐어요.", fenced: false });
    expect(readAloud("코드만 있어요.", "ko", true)).toEqual({ text: "", fenced: true });
  });

  it("has nothing to read in a sentence of marks, emoji or code", () => {
    for (const text of ["🎉🎉", "---", "`a.b()`", "```", "* •", "", "   "])
      expect(read(text)).toBe("");
  });

  it.each([
    ["ko", "5GB 남았어요.", "5기가바이트 남았어요."],
    ["ko", "3 km 걸었어요.", "3킬로미터 걸었어요."],
    ["ko", "기온은 25°C예요.", "기온은 25도예요."],
    ["ko", "120ms 걸렸어요.", "120밀리초 걸렸어요."],
    ["en", "It is 1 km away.", "It is 1 kilometer away."],
    ["en", "It is 2.5 km away.", "It is 2.5 kilometers away."],
    ["en", "Only 10GB left.", "Only 10 gigabytes left."],
    ["ja", "あと5GBです。", "あと5ギガバイトです。"],
    ["zh", "还剩5GB。", "还剩5千兆字节。"],
    ["fr", "Il reste 1 GB.", "Il reste 1 gigaoctet."],
    ["fr", "Il reste 8 GB.", "Il reste 8 gigaoctets."],
    ["de", "Es dauerte 1 ms.", "Es dauerte 1 Millisekunde."],
    ["de", "Es fährt 80 km/h.", "Es fährt 80 Kilometer pro Stunde."],
  ] as const)("%s: %s", (lang, text, said) => {
    expect(read(text, lang)).toBe(said);
  });

  it("leaves a unit that is part of a word, and a number without one", () => {
    expect(read("GBP 환율이 올랐어요.")).toBe("GBP 환율이 올랐어요.");
    expect(read("5GBit 회선이에요.")).toBe("5GBit 회선이에요.");
    expect(read("2026년 12월 21일이에요.")).toBe("2026년 12월 21일이에요.");
  });

  it.each([
    ["ko", "3~5분 걸려요.", "3에서 5분 걸려요."],
    ["en", "It takes 3–5 minutes.", "It takes 3 to 5 minutes."],
    ["ja", "3～5分です。", "3から5分です。"],
    ["de", "Es dauert 3~5 Minuten.", "Es dauert 3 bis 5 Minuten."],
  ] as const)("a range in %s: %s", (lang, text, said) => {
    expect(read(text, lang)).toBe(said);
  });

  it("leaves a dash between numbers, which may be a date or a phone number", () => {
    expect(read("2026-12-21 회의예요.")).toBe("2026-12-21 회의예요.");
  });

  it("reads a list item without its mark, and keeps a minus and a dash inside a sentence", () => {
    expect(read("- **지금:** 3°C이고 체감은 1°C예요.")).toBe("지금: 3도이고 체감은 1도예요.");
    expect(read("2. 장소를 정하세요.")).toBe("장소를 정하세요.");
    expect(read("— 그리고 끝이에요.")).toBe("그리고 끝이에요.");
    expect(read("-6.5°C까지 내려가요.")).toBe("-6.5도까지 내려가요.");
    expect(read("2026. 12. 23. 회의예요.")).toBe("2026. 12. 23. 회의예요.");
    expect(read("서울 - 부산 구간이에요.")).toBe("서울 - 부산 구간이에요.");
  });

  it("reads a long sentence in Korean without losing words", () => {
    const text =
      "오늘은 **세 가지**를 했어요: 빌드를 고치고, `just check` 를 돌리고, 결과를 [PR](https://github.com/x/y/pull/1)에 적었어요.";
    expect(read(text)).toBe(
      "오늘은 세 가지를 했어요: 빌드를 고치고, just check 를 돌리고, 결과를 PR에 적었어요.",
    );
  });
});

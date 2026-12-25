// Her reply's sentences as the brain streams it (#1271, ADR 0611).
import { describe, expect, it } from "vitest";
import { ReplyStream } from "./reply-stream";

/** Feed `text` to a stream `step` characters at a time; every batch it gave, then the tail. */
function feed(text: string, lang: string, step: number) {
  const stream = new ReplyStream(lang);
  const given: string[][] = [];
  for (let at = step; at < text.length + step; at += step) {
    const batch = stream.more(text.slice(0, at));
    if (batch.length) given.push(batch);
  }
  return { given, tail: stream.end(text) };
}

describe("a streamed reply's sentences", () => {
  it("gives each sentence once, as soon as it ends", () => {
    const ko = feed("오늘 일정은 세 개예요. 첫째는 열 시 회의입니다! 둘째는", "ko", 3);
    expect(ko.given.flat()).toEqual(["오늘 일정은 세 개예요.", "첫째는 열 시 회의입니다!"]);
    expect(ko.tail).toEqual(["둘째는"]);

    const en = feed("All set. The file is saved? Yes, in Documents.", "en", 5);
    expect(en.given.flat()).toEqual(["All set.", "The file is saved?"]);
    expect(en.tail).toEqual(["Yes, in Documents."]);

    const ja = feed("わかりました。開きますね。", "ja", 2);
    expect([...ja.given.flat(), ...ja.tail]).toEqual(["わかりました。", "開きますね。"]);
  });

  it("waits for text after a sentence's end before it gives the sentence", () => {
    const stream = new ReplyStream("en");
    expect(stream.more("Done.")).toEqual([]);
    expect(stream.more("Done. N")).toEqual(["Done."]);
    expect(stream.more("Done. N")).toEqual([]);
    // A shorter text (the brain started over) gives nothing new.
    expect(stream.more("Do")).toEqual([]);
    expect(stream.end("Done. Next one.")).toEqual(["Next one."]);
    expect(stream.end("Done. Next one.")).toEqual([]);
  });

  it("gives a tail that ends a sentence once the brain went quiet after it", () => {
    const stream = new ReplyStream("en");
    expect(stream.more("Done.")).toEqual([]);
    expect(stream.settled("Done.")).toEqual(["Done."]);
    expect(stream.settled("Done.")).toEqual([]);
    // What comes after it is the next sentence, given as before.
    expect(stream.more("Done. Next")).toEqual([]);
    expect(stream.more("Done. Next one. A")).toEqual(["Next one."]);
    expect(stream.end("Done. Next one. All set.")).toEqual(["All set."]);
  });

  it.each([
    ["ko", "내일은 아홉 시에 회의가 있어요."],
    ["ko", "정말요?"],
    ["ja", "わかりました。"],
    ["zh", "好的！"],
    ["en", 'He said "yes."'],
    ["fr", "C'est fait (dans Documents)."],
    ["de", "Erledigt…!"],
  ])("a %s tail ending as a sentence does is given: %s", (lang, text) => {
    expect(new ReplyStream(lang).settled(text)).toEqual([text]);
  });

  it.each([
    ["ko", "내일은 아홉 시에"],
    ["ko", "회의는 3."],
    ["en", "Step 1."],
    ["en", "Call Dr."],
    ["en", "For example, e.g."],
    ["en", "   "],
    ["ko", ""],
  ])("a %s tail that may still go on is kept: %j", (lang, text) => {
    const stream = new ReplyStream(lang);
    expect(stream.settled(text)).toEqual([]);
    // It is still given when the reply ends.
    expect(stream.end(text)).toEqual(text.trim() ? [text.trim()] : []);
  });

  it("a settled tail is given once, after sentences already given", () => {
    const stream = new ReplyStream("ko");
    expect(stream.more("첫째예요. 둘째예요.")).toEqual(["첫째예요."]);
    expect(stream.settled("첫째예요. 둘째예요.")).toEqual(["둘째예요."]);
    // A shorter text (the brain started over) gives nothing.
    expect(stream.settled("첫째")).toEqual([]);
    expect(stream.end("첫째예요. 둘째예요.")).toEqual([]);
  });
});

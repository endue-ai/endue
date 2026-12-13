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
});

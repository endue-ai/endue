// What finding counts as a match, and that a long note is looked through a little at a time.
import { afterEach, describe, expect, it, vi } from "vitest";
import { findMatches, firstFrom, MOST, wholeCharacters } from "../ui/matches.js";
import { EditorState, SearchQuery } from "../ui/vendor/editor/editor-component.mjs";

type Found = Parameters<Parameters<typeof findMatches>[2]>[0];
const query = (search: string, { caseSensitive = false, wholeWord = false } = {}) =>
  new SearchQuery({
    search,
    caseSensitive,
    wholeWord,
    literal: true,
    test: wholeCharacters(search, wholeWord),
  });
const find = (text: string, asked: ReturnType<typeof query>) =>
  new Promise<Found>((done) => findMatches(EditorState.create({ doc: text }), asked, done));
/** The matches of `search` in `text`, as [from, the text matched]. */
const found = async (text: string, search: string, how = {}) =>
  (await find(text, query(search, how))).matches.map((m) => [m.from, text.slice(m.from, m.to)]);

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a match", () => {
  it("is the same letters, large or small unless asked", async () => {
    expect(await found("Note, note", "note")).toEqual([
      [0, "Note"],
      [6, "note"],
    ]);
    expect(await found("Note, note", "note", { caseSensitive: true })).toEqual([[6, "note"]]);
    expect(await found("ÉTÉ été", "été")).toHaveLength(2);
  });

  it("is whole syllables, however the file writes them", async () => {
    const composed = "한글 하늘 한";
    const letters = composed.normalize("NFD");
    expect(letters).not.toBe(composed);
    for (const search of ["한", "한".normalize("NFD")]) {
      expect(await found(composed, search)).toEqual([
        [0, "한"],
        [6, "한"],
      ]);
      expect((await found(letters, search)).map(([, text]) => text)).toEqual(
        ["한", "한"].map((text) => text.normalize("NFD")),
      );
    }
    // Half of a syllable, as an input method writes it on the way to the next letter.
    for (const half of ["하", "ㅎ"]) {
      expect((await found(composed, half)).map(([from]) => from)).toEqual(half === "하" ? [3] : []);
      expect(await found(letters, half)).toHaveLength(half === "하" ? 1 : 0);
    }
    expect(await found("ㅎㅎ ㅋㅋ", "ㅎㅎ")).toEqual([[0, "ㅎㅎ"]]);
  });

  it("is whole characters: no accent, joined person or skin tone is cut off", async () => {
    expect(await found("cafe café cafe\u0301", "cafe")).toEqual([[0, "cafe"]]);
    expect(await found("👩 👩‍💻 👍🏽 👍", "👩")).toEqual([[0, "👩"]]);
    expect((await found("👍🏽 👍", "👍")).map(([from]) => from)).toEqual([5]);
  });

  it("is a whole word when asked, from any place in the text", async () => {
    const whole = { wholeWord: true };
    expect(await found("note notes keynote note_1 (note)", "note", whole)).toEqual([
      [0, "note"],
      [27, "note"],
    ]);
    expect(await found("노트 노트를 새노트", "노트", whole)).toEqual([[0, "노트"]]);
    // Read from the middle of a word, what is left of it does not become one.
    const state = EditorState.create({ doc: "keynote" });
    expect(query("note", whole).getCursor(state, 3).next().done).toBe(true);
  });

  it("is taken as it is written: no pattern, no escapes", async () => {
    expect(await found("a.b axb \\n [x]", "a.b")).toEqual([[0, "a.b"]]);
    expect(await found("a\nb \\n", "\\n")).toEqual([[4, "\\n"]]);
    expect(await found("- [x] done", "[x]")).toEqual([[2, "[x]"]]);
  });

  it("does not share its letters with the next", async () => {
    expect((await found("aaaaa", "aa")).map(([from]) => from)).toEqual([0, 2]);
  });
});

describe("a long note", () => {
  it("is looked through a little at a time, and no match is lost between two looks", async () => {
    const line = "가나다 endue words\n".normalize("NFD");
    const text = line.repeat(Math.ceil(120_000 / line.length));
    const expected = (word: string) => text.split(word.normalize("NFD")).length - 1;
    for (const word of ["나다", "endue", "words", "s"]) {
      const { matches, more } = await find(text, query(word));
      expect(matches).toHaveLength(expected(word));
      expect(new Set(matches.map((m) => m.from)).size).toBe(matches.length);
      expect(more).toBe(false);
    }
  });

  it("gives the page its turn back while it looks, and stops when told to", async () => {
    vi.useFakeTimers();
    let now = 0;
    // Each look at the clock is 5 ms after the last.
    vi.spyOn(performance, "now").mockImplementation(() => (now += 5));
    const done = vi.fn();
    const state = EditorState.create({ doc: "endue ".repeat(50_000) });
    findMatches(state, query("x"), done);
    expect(done).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(done).toHaveBeenCalledExactlyOnceWith({ matches: [], more: false });

    done.mockClear();
    findMatches(state, query("endue"), done)();
    vi.runAllTimers();
    expect(done).not.toHaveBeenCalled();
  });

  it.each([
    [MOST - 1, MOST - 1, false],
    [MOST, MOST, false],
    [MOST + 1, MOST, true],
  ])("with %i matches counts %i, and says whether there are more", async (all, counted, more) => {
    const result = await find("ab".repeat(all), query("a"));
    expect(result.matches).toHaveLength(counted);
    expect(result.more).toBe(more);
  });

  it("has none when it is empty", async () => {
    expect(await find("", query("a"))).toEqual({ matches: [], more: false });
  });
});

it("finds the first match from a place on", () => {
  const matches = [2, 5, 9].map((from) => ({ from, to: from + 1 }));
  expect([0, 2, 3, 5, 9, 10].map((at) => firstFrom(matches, at))).toEqual([0, 0, 1, 1, 2, -1]);
  expect(firstFrom([], 0)).toBe(-1);
});

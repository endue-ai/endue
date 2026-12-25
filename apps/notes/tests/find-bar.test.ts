// @vitest-environment jsdom
// Find and replace over a note's text: what the bar says, where it takes the person and what it changes.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openEditor } from "./page";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** An editor over `text` with the bar open, and what a person does with it. */
function finding(text: string, options: Parameters<typeof openEditor>[1] = {}) {
  const editor = openEditor(text, options);
  const { view, field } = editor;
  const part = <T extends HTMLElement = HTMLElement>(selector: string) =>
    view.element.querySelector<T>(`.find-bar ${selector}`) as T;
  const named = (name: string) => part<HTMLInputElement>(`[name="${name}"]`);
  const type = (name: string, value: string) => {
    named(name).value = value;
    named(name).dispatchEvent(new Event("input", { bubbles: true }));
  };
  const tick = (name: string) => named(name).click();
  /** What the bar says once it has counted. */
  const says = () => {
    vi.advanceTimersByTime(200);
    return part(".count").textContent;
  };
  view.find();
  return {
    ...editor,
    named,
    type,
    tick,
    says,
    /** Look for `words`, as typed, and wait for what they find. */
    look(words: string) {
      type("search", words);
      return says();
    },
    /** The text selected in the note. */
    at: () => [field.selectionStart, field.value.slice(field.selectionStart, field.selectionEnd)],
    enter: (name = "search", more: KeyboardEventInit = {}) =>
      editor.press("Enter", more, named(name)),
    open: () => view.element.querySelector(".find-bar") !== null,
  };
}

describe("finding", () => {
  it("opens with its field ready, says nothing, and closes back to the text", () => {
    const { says, named, press, open, content } = finding("one");
    expect(document.activeElement).toBe(named("search"));
    expect(says()).toBe("");
    expect(press("Escape", {}, named("search"))).toBe(false);
    expect(open()).toBe(false);
    expect(document.activeElement).toBe(content);
  });

  it("goes to the first match from the caret while the words are typed", () => {
    const { look, at } = finding("note, no, note, not", { caret: 6 });
    expect(look("no")).toBe("2 of 4");
    expect(at()).toEqual([6, "no"]);
    // The next letters are looked for from where the person was, not from what "no" had found.
    expect(look("not")).toBe("2 of 3");
    expect(at()).toEqual([10, "not"]);
    expect(look("notes")).toBe("No matches");
    expect(look("")).toBe("");
  });

  it("begins again at the top past the last one, and goes on and back", () => {
    const { look, at, enter, says } = finding("a1 a2 a3", { caret: 8 });
    expect(look("a")).toBe("1 of 3");
    enter();
    expect(says()).toBe("2 of 3");
    enter();
    enter();
    expect(at()).toEqual([0, "a"]);
    enter("search", { shiftKey: true });
    expect(says()).toBe("3 of 3");
  });

  it("finds from the caret when Enter comes before the words were looked for", () => {
    const { look, type, enter, at } = finding("no note no note");
    look("no");
    expect(at()).toEqual([0, "no"]);
    type("search", "note");
    enter();
    expect(at()).toEqual([3, "note"]);
  });

  it("does not take the person away once they are in the text again", () => {
    const { type, view, field, says } = finding("one two two");
    type("search", "two");
    field.setSelectionRange(1, 1);
    view.select();
    expect(says()).toBe("2 matches");
    expect(field.selectionStart).toBe(1);
  });

  it("matches the case and whole words when asked", () => {
    const { look, tick, says } = finding("Note note notes");
    expect(look("note")).toBe("1 of 3");
    tick("case");
    expect(says()).toBe("1 of 2");
    tick("word");
    expect(says()).toBe("1 of 1");
  });

  it("takes the words selected in the text, and the last ones for the next note", () => {
    const { view, field, named, says, press, content } = finding("one two\nthree two");
    field.setSelectionRange(4, 7);
    view.select();
    view.focus();
    expect(press("f", { ctrlKey: true }, content)).toBe(false);
    expect(named("search").value).toBe("two");
    expect(says()).toBe("1 of 2");
    // Lines are text to work in, not words to find.
    field.setSelectionRange(4, 13);
    view.select();
    view.focus();
    view.find();
    expect(named("search").value).toBe("two");

    field.value = "two again";
    field.setSelectionRange(9, 9);
    view.open(false);
    expect(press("F3")).toBe(false);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 3]);
    view.find();
    expect(named("search").value).toBe("two");
  });

  it("asks what to find where the keys for the next match have nothing to look for", () => {
    const { press, open, named } = finding("one");
    press("Escape", {}, named("search"));
    expect(press("g", { ctrlKey: true })).toBe(false);
    expect(open()).toBe(true);
    // Git's own chord stays the desk's.
    expect(press("G", { ctrlKey: true, shiftKey: true }, named("search"))).toBe(true);
  });

  it("counts again when the text changes under it", () => {
    const { look, view, field, says } = finding("two");
    expect(look("two")).toBe("1 of 1");
    field.value = "two two two";
    view.update(field.value);
    expect(says()).toMatch(/3/u);
  });

  it("says there are more than it counts", () => {
    const { look, enter, says } = finding("a ".repeat(10_050), { caret: 20_050 });
    // Past the last one counted, the nearest is still the one gone to.
    expect(look("a")).toBe("10,000+ matches");
    enter();
    expect(says()).toBe("10,000+ matches");
  });

  it("says it in the page's language, and again when that changes", () => {
    const { look, messages, named } = finding("하나 하나", { language: "ko" });
    expect(named("search").placeholder).toBe("찾기");
    expect(look("하나")).toBe("2건 중 1번째");
    messages.set("fr");
    expect(named("search").placeholder).toBe("Rechercher");
    expect(document.querySelector(".find-bar .count")?.textContent).toBe("1 sur 2");
  });
});

describe("an input method", () => {
  it("finds the syllable as it is written, and its last key only ends it", () => {
    const { type, says, press, named, at } = finding("하나 한글 한글");
    for (const [written, said] of [
      ["ㅎ", "No matches"],
      ["하", "1 of 1"],
      ["한", "1 of 2"],
      ["한ㄱ", "No matches"],
      ["한그", "No matches"],
      ["한글", "1 of 2"],
    ] as const) {
      type("search", written);
      expect(says(), written).toBe(said);
    }
    expect(at()).toEqual([3, "한글"]);
    press("Enter", { isComposing: true }, named("search"));
    // It says the same words again when it is done with them.
    type("search", "한글");
    expect(at()).toEqual([3, "한글"]);
    press("Enter", {}, named("search"));
    expect(at()).toEqual([6, "한글"]);
  });
});

describe("replacing", () => {
  it("puts the words in place of the match and goes to the next", () => {
    const { look, type, enter, field, says, at } = finding("one two one");
    look("one");
    type("replace", "1");
    expect(enter("replace")).toBe(false);
    expect(field.value).toBe("1 two one");
    expect(at()).toEqual([6, "one"]);
    expect(says()).toBe("1 of 1");
    enter("replace");
    expect(field.value).toBe("1 two 1");
    expect(says()).toBe("No matches");
    enter("replace");
    expect(field.value).toBe("1 two 1");
  });

  it("changes them all as one step, says how many, and one key takes it back", () => {
    const { look, type, named, field, edits, says, press, enter } = finding("a b a b a");
    look("a");
    type("replace", "aa");
    edits.length = 0;
    named("all").click();
    expect(field.value).toBe("aa b aa b aa");
    expect(edits).toEqual(["aa b aa b aa"]);
    expect(says()).toBe("3 replaced");
    press("z", { ctrlKey: true });
    expect(field.value).toBe("a b a b a");
    expect(says()).toBe("1 of 3");
    enter("replace", { ctrlKey: true });
    expect(field.value).toBe("aa b aa b aa");
  });

  it("takes the words as they are written, and nothing at all as nothing", () => {
    const { look, type, named, field } = finding("a.b axb");
    look("a.b");
    type("replace", "$&\\n");
    named("all").click();
    expect(field.value).toBe("$&\\n axb");
    look("axb");
    type("replace", "");
    named("one").click();
    expect(field.value).toBe("$&\\n ");
  });

  it("never cuts a syllable, however the file writes it", () => {
    const { look, type, named, field } = finding("하 한 할".normalize("NFD"));
    expect(look("하")).toBe("1 of 1");
    type("replace", "가");
    named("all").click();
    expect(field.value).toBe(`가 ${"한 할".normalize("NFD")}`);
  });

  it("does nothing with nothing to find", () => {
    const { type, named, enter, field, edits } = finding("a");
    type("replace", "b");
    named("all").click();
    enter("replace");
    expect(field.value).toBe("a");
    expect(edits).toEqual([]);
  });
});

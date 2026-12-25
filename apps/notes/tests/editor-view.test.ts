// @vitest-environment jsdom
// The editor component over the note's field: what is typed reaches the field and the app, another text
// for the same note keeps the caret and undo, and the keys that are the editor's own.
import { describe, expect, it, vi } from "vitest";
import { changeTo } from "../ui/editor-view.js";
import { openEditor } from "./page";

describe("typing", () => {
  it("reaches the field and the app, with the caret", () => {
    const { view, field, edits } = openEditor("ab", { caret: 1 });
    view.insert("노트");
    expect(field.value).toBe("a노트b");
    expect([field.selectionStart, field.selectionEnd]).toEqual([3, 3]);
    expect(edits).toEqual(["a노트b"]);
  });

  it.each([
    ["  - a|", "  - a\n  |"],
    ["\t\ta|b", "\t\ta\n\t\t|b"],
    ["|  a", "\n|  a"],
    [" |  a", " \n |  a"],
    ["\u3000가|", "\u3000가\n\u3000|"],
    ["a|", "a\n|"],
    ["|", "\n|"],
  ])("Enter in %j begins the next line as far in", (before, after) => {
    const caret = before.indexOf("|");
    const { field, press } = openEditor(before.replace("|", ""), { caret });
    expect(press("Enter")).toBe(false);
    expect(field.value).toBe(after.replace("|", ""));
    expect(field.selectionStart).toBe(after.indexOf("|"));
  });

  it("is taken back and put back by the keys for it", () => {
    const { view, field, press } = openEditor("a", { caret: 1 });
    view.insert("b");
    expect(press("z", { ctrlKey: true })).toBe(false);
    expect(field.value).toBe("a");
    expect(press("y", { ctrlKey: true })).toBe(false);
    expect(field.value).toBe("ab");
    press("z", { ctrlKey: true });
    expect(press("Z", { ctrlKey: true, shiftKey: true })).toBe(false);
    expect(field.value).toBe("ab");
    // With nothing left to take back, the key is still the editor's: the desk has another use for it.
    press("z", { ctrlKey: true });
    expect(press("z", { ctrlKey: true })).toBe(false);
  });

  it("leaves Tab and the desk's own keys alone", () => {
    const { field, press } = openEditor("a", { caret: 1 });
    expect(press("Tab")).toBe(true);
    expect(press("Escape")).toBe(true);
    for (const key of ["b", "o", "s", "w", "n", "t", "k", "/", "[", "]", ","])
      expect(press(key, { ctrlKey: true }), key).toBe(true);
    expect(press("G", { ctrlKey: true, shiftKey: true })).toBe(true);
    expect(press("1", { altKey: true })).toBe(true);
    expect(field.value).toBe("a");
  });
});

describe("another text for the same note", () => {
  it("keeps the caret with its words, tells the app nothing, and is not the person's to undo", () => {
    const { view, field, edits, press } = openEditor("one\ntwo\n", { caret: 7 });
    view.insert("!");
    edits.length = 0;
    // Something else wrote a line over it: the field has the new text first.
    field.value = "zero\none\ntwo!\n";
    view.update(field.value);
    expect(field.value).toBe("zero\none\ntwo!\n");
    expect(field.selectionStart).toBe("zero\none\ntwo!".length);
    expect(edits).toEqual([]);
    press("z", { ctrlKey: true });
    expect(field.value).toBe("zero\none\ntwo\n");
  });

  it("begins with nothing to undo when it is another note", () => {
    const { view, field, press } = openEditor("one", { caret: 3 });
    view.insert("!");
    field.value = "another";
    field.setSelectionRange(2, 4, "backward");
    view.open(false);
    press("z", { ctrlKey: true });
    expect(field.value).toBe("another");
    expect([field.selectionStart, field.selectionEnd, field.selectionDirection]).toEqual([
      2,
      4,
      "backward",
    ]);
  });

  it.each([
    ["", ""],
    ["", "a"],
    ["a", ""],
    ["abc", "abc"],
    ["abc", "abXc"],
    ["aaa", "aa"],
    ["aa", "aaa"],
    ["abab", "ab"],
    ["한글", "한 글"],
    ["one\ntwo", "zero\none\ntwo\nthree"],
  ])("changes %j into %j and touches no more than it must", (from, to) => {
    const { from: start, to: end, insert } = changeTo(from, to);
    expect(from.slice(0, start) + insert + from.slice(end)).toBe(to);
    expect(end).toBeGreaterThanOrEqual(start);
    if (from === to) expect([end - start, insert]).toEqual([0, ""]);
    expect(insert.length).toBeLessThanOrEqual(Math.max(0, to.length - from.length) + (end - start));
  });
});

it("says in the page's language what a screen reader hears, also after it changes", async () => {
  const { view, field, messages, press } = openEditor("one two one", { language: "de" });
  view.find();
  const input = view.element.querySelector<HTMLInputElement>('[name="search"]') as HTMLInputElement;
  input.value = "one";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  const heard = () => view.element.querySelector(".cm-announced")?.textContent;
  press("Enter", {}, input);
  await vi.waitFor(() => expect(heard()).toBe("Aktueller Treffer. one two one in Zeile 1."));
  messages.set("en");
  press("Enter", {}, input);
  await vi.waitFor(() => expect(heard()).toBe("Current match. one two one on line 1."));
  expect(field.selectionStart).toBe(8);
});

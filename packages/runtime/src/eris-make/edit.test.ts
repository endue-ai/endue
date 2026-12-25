// Eris changes part of an app she made (#1935): exact replacements, each found once, applied in
// order, all or nothing, the other files left as they are.
import { describe, expect, it } from "vitest";
import { applyEdits, EDITS_MOST, readEdits } from "./edit";

const files = () => [
  { path: "index.html", text: "<h1>Todo</h1>\n<ul><li>Milk</li></ul>\n<p>done</p>" },
  { path: "lib/app.js", text: "const items = ['Milk'];" },
];

describe("applyEdits", () => {
  it("applies the replacements in order, each on the text the one before left", () => {
    const given = files();
    const out = applyEdits(given, [
      { find: "<li>Milk</li>", replace: "<li>Milk</li><li>Eggs</li>" },
      { find: "<li>Eggs</li>", replace: "<li>Bread</li>" },
      { find: "'Milk'", replace: "'Milk', 'Bread'", path: "lib/app.js" },
    ]);
    expect(out[0]?.text).toBe("<h1>Todo</h1>\n<ul><li>Milk</li><li>Bread</li></ul>\n<p>done</p>");
    expect(out[1]?.text).toBe("const items = ['Milk', 'Bread'];");
    // The files given are not changed.
    expect(given).toEqual(files());
  });

  it("leaves the files no edit names as they are, and puts the new text in as it is", () => {
    const out = applyEdits(files(), [{ find: "done", replace: "$& 끝났어요 $1" }]);
    expect(out[0]?.text).toContain("<p>$& 끝났어요 $1</p>");
    expect(out[1]).toEqual(files()[1]);
  });

  it("refuses a text that is not there, and says to read the app again", () => {
    expect(() => applyEdits(files(), [{ find: "<li>Tea</li>", replace: "x" }])).toThrow(
      /Edit 1: .*not in index\.html.*read/i,
    );
  });

  it("refuses a text found more than once, and says how many times", () => {
    expect(() => applyEdits(files(), [{ find: "Milk", replace: "Tea" }])).not.toThrow();
    expect(() => applyEdits(files(), [{ find: "li>", replace: "x" }])).toThrow(
      /Edit 1: .*2 times.*once/,
    );
    // Overlapping finds count too.
    const aaa = [{ path: "index.html", text: "aaa" }];
    expect(() => applyEdits(aaa, [{ find: "aa", replace: "b" }])).toThrow(/2 times/);
  });

  it("changes nothing when any edit fails, and names the one that did", () => {
    const given = files();
    expect(() =>
      applyEdits(given, [
        { find: "<p>done</p>", replace: "<p>later</p>" },
        { find: "<p>done</p>", replace: "<p>again</p>" },
      ]),
    ).toThrow(/Edit 2: /);
    expect(given).toEqual(files());
  });

  it("refuses a file the app does not have", () => {
    expect(() => applyEdits(files(), [{ find: "x", replace: "y", path: "style.css" }])).toThrow(
      /Edit 1: .*no file style\.css/,
    );
  });
});

describe("readEdits", () => {
  it("takes find, replace and an optional path", () => {
    expect(
      readEdits([
        { find: "a", replace: "" },
        { find: "b", replace: "c", path: "lib/app.js" },
      ]),
    ).toEqual([
      { find: "a", replace: "" },
      { find: "b", replace: "c", path: "lib/app.js" },
    ]);
  });

  it("refuses what is not a list of edits, with what to give", () => {
    expect(() => readEdits(undefined)).toThrow(/edits/);
    expect(() => readEdits([])).toThrow(/at least one/);
    expect(() => readEdits("swap a for b")).toThrow(/edits/);
    expect(() => readEdits([{ find: "", replace: "x" }])).toThrow(/Edit 1: find is empty/);
    expect(() => readEdits([{ find: "a" }])).toThrow(/Edit 1: replace/);
    expect(() => readEdits([{ find: 3, replace: "x" }])).toThrow(/Edit 1: find/);
    const many = Array.from({ length: EDITS_MOST + 1 }, (_, n) => ({ find: `f${n}`, replace: "" }));
    expect(() => readEdits(many)).toThrow(new RegExp(`at most ${EDITS_MOST}`));
    expect(readEdits(many.slice(0, EDITS_MOST))).toHaveLength(EDITS_MOST);
  });
});

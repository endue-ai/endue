// Undo and Redo of cell edits (CT-03): each edit is one step, an agent's range is one step, a new
// edit drops what was undone, and edits kept across a sleep are not steps.
import { describe, expect, it } from "vitest";
import { createCsvDoc } from "../ui/csv-edit.js";
import { parseSyntax } from "../ui/csv-syntax.js";

const doc = () => createCsvDoc(parseSyntax(new TextEncoder().encode("a,b\n1,2\n"), ","));
const shown = (d: ReturnType<typeof doc>) => [d.text(1, 0) ?? "1", d.text(1, 1) ?? "2"];

describe("the edit history", () => {
  it("undo_takes_back_one_edit_and_redo_takes_it_again", () => {
    const d = doc();
    expect(d.history()).toEqual({ undo: false, redo: false });
    d.set(1, 0, "10");
    d.set(1, 1, "20");
    expect(d.undo()).toEqual([{ r: 1, c: 1 }]);
    expect(shown(d)).toEqual(["10", "2"]);
    expect(d.modified).toBe(true);
    expect(d.undo()).toEqual([{ r: 1, c: 0 }]);
    expect(shown(d)).toEqual(["1", "2"]);
    // Back to the file on disk: nothing left to save.
    expect(d.modified).toBe(false);
    expect(d.undo()).toBeNull();
    expect(d.redo()).toEqual([{ r: 1, c: 0 }]);
    expect(shown(d)).toEqual(["10", "2"]);
    expect(d.history()).toEqual({ undo: true, redo: true });
  });

  it("a_new_edit_drops_what_was_undone", () => {
    const d = doc();
    d.set(1, 0, "10");
    d.undo();
    d.set(1, 1, "20");
    expect(d.history()).toEqual({ undo: true, redo: false });
    expect(d.redo()).toBeNull();
  });

  it("an_undo_while_a_save_is_written_stays_unsaved", () => {
    const d = doc();
    d.set(1, 0, "10");
    const save = d.save();
    d.undo();
    save.commit();
    // The file now holds "10"; the grid shows "1", which a save still has to write.
    expect(shown(d)).toEqual(["1", "2"]);
    expect(d.modified).toBe(true);
    expect(d.edits()).toEqual([[1, 0, "1"]]);
  });

  it("an_agents_range_is_one_step_and_a_kept_edit_is_none", () => {
    const d = doc();
    d.setMany([
      { r: 1, c: 0, text: "x" },
      { r: 1, c: 1, text: "y" },
    ]);
    expect(shown(d)).toEqual(["x", "y"]);
    d.undo();
    expect(shown(d)).toEqual(["1", "2"]);
    const kept = doc();
    kept.set(1, 0, "restored", false);
    expect(kept.history()).toEqual({ undo: false, redo: false });
  });
});

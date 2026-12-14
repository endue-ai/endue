// A command's values, asked on the talk line one at a time (ADR 0755).
import { describe, expect, it } from "vitest";
import { answer, back, given, questions, start } from "./talk-args";

const schema = {
  type: "object",
  properties: {
    name: { type: "string", description: "The desktop's new name" },
    count: { type: "integer" },
    side: { type: "string", enum: ["left", "right"] },
    note: { type: "string" },
  },
  required: ["name", "side", "count"],
};
const rename = { id: "desk.shell.desktop-rename", label: "Rename the desktop", argsSchema: schema };

describe("a command's values on the talk line", () => {
  it("asks each required one in order, a pick where the schema lists the values", () => {
    expect(questions(schema)).toEqual([
      { name: "name", title: "The desktop's new name", type: "string", pick: null },
      { name: "side", title: "side", type: "string", pick: ["left", "right"] },
      { name: "count", title: "count", type: "integer", pick: null },
    ]);
    expect(
      questions({ properties: { on: { type: "boolean" } }, required: ["on"] })[0]?.pick,
    ).toEqual(["true", "false"]);
    expect(questions(undefined)).toEqual([]);
  });

  it("an answer moves on, the last runs the command with every value read as its type", () => {
    let step = answer(start(rename), "Work");
    if (step.run !== undefined) throw new Error("ran too soon");
    step = answer(step.asking, "right");
    if (step.run !== undefined) throw new Error("ran too soon");
    expect(answer(step.asking, "3")).toEqual({
      run: "desk.shell.desktop-rename",
      args: { name: "Work", side: "right", count: 3 },
    });
  });

  it("an answer that does not read as its type is asked again, saying why", () => {
    const first = start(rename);
    expect(answer(first, "  ")).toEqual({
      asking: first,
      why: { key: "askText", title: "The desktop's new name" },
    });
    const side = { ...first, at: 1, values: { name: "Work" } };
    expect(answer(side, "up")).toMatchObject({ why: { key: "askPick", choices: "left, right" } });
    const count = { ...first, at: 2, values: { name: "Work", side: "left" } };
    expect(answer(count, "2.5")).toMatchObject({ why: { key: "askInteger", title: "count" } });
  });

  it("escape steps back one, keeping the answer given to change it, then out", () => {
    const at2 = { ...start(rename), at: 2, values: { name: "Work", side: "left" } };
    const at1 = back(at2);
    expect(at1).toMatchObject({ at: 1, values: { name: "Work", side: "left" } });
    const at0 = at1 && back(at1);
    expect(at0).toMatchObject({ at: 0, values: { name: "Work" } });
    // The text given before comes back to change; a pick's does not.
    expect(at0 && given(at0)).toBe("Work");
    expect(at1 && given(at1)).toBe("");
    expect(at0 && back(at0)).toBeNull();
  });
});

// @vitest-environment jsdom
// The parts of her answer in one list (ADR 0891): what a brain is told a part takes, what is read,
// what is drawn and what Eris is told of it are held to the same list, so none drifts from another.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CARD_TOOL, UPDATE_TOOL } from "../eris-card/commands";
import { keptView, readCard } from "../eris-card/model";
import { Answers } from "./answers";
import { BLOCK_TYPES, readBlocks } from "./blocks";
import { CONTROL, exampleOf, PART_SPECS, PARTS_SAID } from "./parts";
import { patched, readChange } from "./patch";
import { type Hooks, renderBlocks } from "./render";
import { seenOf } from "./seen";

const hooks: Hooks = {
  words: {
    prev: "Previous",
    next: "Next",
    stepOf: "{n} / {m}",
    best: "Best pick",
    up: "Up",
    down: "Down",
    flat: "No change",
    table: "Table",
    value: "Value",
    less: "Less",
    more: "More",
  },
  locale: "en-US",
  did: () => {},
  say: () => {},
};

describe("the parts in one list", () => {
  it("names every part there is, once, in the parts' order", () => {
    expect(Object.keys(PART_SPECS)).toEqual([...BLOCK_TYPES]);
    expect(new Set(BLOCK_TYPES).size).toBe(BLOCK_TYPES.length);
  });

  for (const type of BLOCK_TYPES) {
    it(`${type}: its example reads, is drawn, is said to Eris, is kept and can be set in place`, () => {
      const example = exampleOf(type);
      // Beside the control its formulas read.
      const [, block] = readBlocks([CONTROL, example]);
      expect(block?.type).toBe(type);
      // Read, it is what was written: nothing of the example is dropped or changed.
      expect(block).toMatchObject(example);
      const [, part] = renderBlocks(readBlocks([CONTROL, example]), {}, hooks);
      expect(part?.dataset.part).toBe(type);
      expect((part?.textContent ?? "").length + (part?.children.length ?? 0)).toBeGreaterThan(0);
      const answers = new Answers();
      answers.add({
        title: type,
        tier: "blocks",
        seconds: 60,
        blocks: readBlocks([CONTROL, example]),
      });
      const shows = seenOf(answers)?.seen[0]?.shows ?? "";
      expect(shows.split(" | ")).toHaveLength(2);
      expect(shows.split(" | ")[1]?.length).toBeGreaterThan(0);
      // A formula is said by its number, never by its text.
      expect(shows).not.toContain("=guests");
      const card = readCard({ title: type, blocks: [CONTROL, example] });
      expect(() =>
        keptView(card, { id: `eris.${type}`, title: type, createdAt: "2026-12-22T00:00:00Z" }),
      ).not.toThrow();
      const next = patched(
        readBlocks([CONTROL, { type: "lead", text: "x" }]),
        {},
        readChange({ set: [{ index: 1, block: example }] }),
      );
      expect(next.blocks[1]?.type).toBe(type);
    });

    it(`${type}: what the brain is told it takes names every field of its example`, () => {
      const { shape, example } = PART_SPECS[type];
      for (const field of Object.keys(example)) expect(shape, `${type}.${field}`).toContain(field);
      expect(PARTS_SAID).toContain(`${type} ${shape}`);
    });
  }

  it("the tool's description is written from the list, and both tools take every part", () => {
    expect(CARD_TOOL.description).toContain(PARTS_SAID);
    const types = (schema: unknown) => JSON.stringify(schema);
    for (const type of BLOCK_TYPES) {
      expect(types(CARD_TOOL.args), type).toContain(`"${type}"`);
      expect(types(UPDATE_TOOL.args), type).toContain(`"${type}"`);
    }
    // It says how a part stands among her words, in the fence the desk reads.
    expect(CARD_TOOL.description).toContain("a fence named part");
    expect(CARD_TOOL.description).toContain('```part {"type":"chart"');
  });

  it("both tools' descriptions fit what the bridge's contract takes, with the parts they grow by", () => {
    const { $defs } = JSON.parse(
      readFileSync(
        join(import.meta.dirname, "../../../../specs/bridge/v0/cmd.schema.json"),
        "utf8",
      ),
    );
    const most = $defs.CmdRegisterParams.properties.description.maxLength;
    for (const tool of [CARD_TOOL, UPDATE_TOOL])
      expect(tool.description?.length).toBeLessThanOrEqual(most);
  });
});

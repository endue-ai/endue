// The instant tier (ADR 0875): her words, as they come, laid out as parts with no extra call, so
// every answer shows as something to see.
import { describe, expect, it } from "vitest";
import { autoBlocks, titleOf } from "./auto";

describe("her words as parts", () => {
  it("the first sentence leads and the rest is text", () => {
    expect(autoBlocks("Yes. The meeting moved to 3 pm because Mina is out.")).toEqual([
      { type: "lead", text: "Yes. The meeting moved to 3 pm because Mina is out." },
    ]);
    const long = `It will rain tomorrow afternoon. ${"Bring an umbrella if you go out. ".repeat(8)}`;
    const [lead, rest] = autoBlocks(long);
    expect(lead).toEqual({ type: "lead", text: "It will rain tomorrow afternoon." });
    expect(rest).toMatchObject({ type: "text" });
  });

  it("numbered lines become steps, with a bold or named title", () => {
    const blocks = autoBlocks(
      "Here is how to share your screen.\n\n1. **Open** the call window\n2. Share: pick the window\n3. Stop when done",
    );
    expect(blocks).toEqual([
      { type: "lead", text: "Here is how to share your screen." },
      {
        type: "steps",
        items: [
          { title: "Open", text: "the call window" },
          { title: "Share", text: "pick the window" },
          { title: "Stop when done" },
        ],
      },
    ]);
  });

  it("a table, task boxes, label and value lines and bullets each become their part", () => {
    const blocks = autoBlocks(
      [
        "Two days work.",
        "",
        "| Day | Free |",
        "| --- | ---: |",
        "| Tue | 4 |",
        "| Thu | 2 |",
        "",
        "- [x] Book the room",
        "- [ ] Send the invite",
        "",
        "Rate: 3.5%",
        "Term: 12 months",
        "",
        "- Tuesday suits most",
        "- Thursday is the fallback",
      ].join("\n"),
    );
    expect(blocks.map((b) => b.type)).toEqual(["lead", "table", "checklist", "rows", "list"]);
    expect(blocks[1]).toEqual({
      type: "table",
      columns: ["Day", "Free"],
      rows: [
        ["Tue", 4],
        ["Thu", 2],
      ],
    });
    expect(blocks[2]).toEqual({
      type: "checklist",
      items: [{ text: "Book the room", done: true }, { text: "Send the invite" }],
    });
    expect(blocks[3]).toEqual({
      type: "rows",
      items: [
        { label: "Rate", value: "3.5%" },
        { label: "Term", value: "12 months" },
      ],
    });
  });

  it("Korean sentences lead too, and words still coming never fail", () => {
    expect(autoBlocks("화요일 오후가 비어 있어요. 3시부터 5시까지예요.")[0]).toEqual({
      type: "lead",
      text: "화요일 오후가 비어 있어요. 3시부터 5시까지예요.",
    });
    for (const partial of ["| Day |", "1.", "- [", "```js\nlet a", "", "   "]) {
      expect(() => autoBlocks(partial)).not.toThrow();
    }
    expect(autoBlocks("")).toEqual([]);
  });

  it("an answer is named by what the person said, else by its lead", () => {
    expect(titleOf("  이번 주 빈 시간   알려줘 ", [])).toBe("이번 주 빈 시간 알려줘");
    expect(titleOf("", [{ type: "lead", text: "Two slots are free." }])).toBe(
      "Two slots are free.",
    );
  });
});

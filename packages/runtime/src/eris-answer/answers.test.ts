// Her recent answers (ADR 0875): the last eight in order, the one her place shows, up to three out
// in windows of their own, what the person did in each, and what Eris is told of those on screen.
import { describe, expect, it } from "vitest";
import { Answers, KEEP, OUT } from "./answers";
import { seenOf } from "./seen";

const add = (answers: Answers, title: string) =>
  answers.add({ title, blocks: [{ type: "lead", text: title }], tier: "words", seconds: 20 });

describe("her recent answers", () => {
  it("keeps the last eight, the newest shown and open", () => {
    const answers = new Answers();
    for (let n = 1; n <= KEEP + 2; n++) add(answers, `A${n}`);
    expect(answers.list.map((a) => a.title)).toEqual([
      "A3",
      "A4",
      "A5",
      "A6",
      "A7",
      "A8",
      "A9",
      "A10",
    ]);
    expect(answers.get(answers.current)?.title).toBe("A10");
    expect(answers.open).toBe(true);
    expect(answers.go(1)).toBe(false);
    expect(answers.go(-1)).toBe(true);
    expect(answers.get(answers.current)?.title).toBe("A9");
  });

  it("three out in windows at most: a fourth sends the oldest back; paging skips those out", () => {
    const answers = new Answers();
    const [a, b, c, d] = ["A", "B", "C", "D"].map((t) => add(answers, t));
    if (!a || !b || !c || !d) throw new Error("four answers");
    answers.pop(d.id);
    expect(answers.get(answers.current)?.title).toBe("C");
    answers.pop(b.id);
    answers.pop(a.id);
    expect(answers.out).toEqual([d.id, b.id, a.id]);
    expect(answers.pop(c.id)).toBe(d.id);
    expect(answers.out).toHaveLength(OUT);
    // C was the one shown and is out now: the place shows D, back in its list.
    expect(answers.get(answers.current)?.title).toBe("D");
    expect(answers.go(-1)).toBe(false);
    answers.back(b.id);
    expect(answers.get(answers.current)?.title).toBe("B");
    expect(answers.isOut(b.id)).toBe(false);
  });

  it("what the person does stays with the answer and keeps it open", () => {
    const answers = new Answers();
    const a = add(answers, "Steps");
    expect(a.touched).toBe(false);
    answers.did(a.id, "1", 2);
    expect(answers.get(a.id)?.did).toEqual({ "1": 2 });
    expect(answers.get(a.id)?.touched).toBe(true);
  });

  it("Eris is told the answer in her place first, then those out, with what the person did", () => {
    const answers = new Answers();
    expect(seenOf(answers)).toBeUndefined();
    const plan = answers.add({
      title: "Savings plan",
      tier: "template",
      seconds: 30,
      blocks: [
        { type: "lead", text: "You save **6,000,000** won." },
        { type: "steps", items: [{ title: "Pick a term" }, { title: "Set the day" }] },
        { type: "choices", items: ["12 months", "18 months"] },
      ],
    });
    const free = add(answers, "Free time");
    answers.pop(free.id);
    answers.did(plan.id, "1", 1);
    answers.did(plan.id, "2", "18 months");
    expect(seenOf(answers)).toEqual({
      count: 2,
      seen: [
        {
          title: "Savings plan",
          position: 1,
          where: "place",
          shows:
            "You save 6,000,000 won. | 2 steps: Pick a term; Set the day | choices: 12 months / 18 months",
          did: ["on step 2 of 2: Set the day", "picked: 18 months"],
        },
        { title: "Free time", position: 2, where: "window", shows: "Free time" },
      ],
    });
    answers.fold();
    expect(seenOf(answers)?.seen.map((s) => s.where)).toEqual(["window"]);
    answers.closeOut(free.id);
    expect(seenOf(answers)).toBeUndefined();
  });
});

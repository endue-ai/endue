// A formula of her answer (ADR 0889): arithmetic over the names of sliders and steppers, read and
// worked out without running anything, with a reason a brain can act on when it does not read.
import { describe, expect, it } from "vitest";
import { FORMULA, formulaOf, isFormula, isName, numberOf } from "./formula";

const value = (text: string, env: Record<string, number> = {}) => formulaOf(text).of(env);

describe("a formula", () => {
  it("is text that starts with =, and nothing else", () => {
    expect([
      isFormula("=a"),
      isFormula("a=b"),
      isFormula(" =a"),
      isFormula(3),
      isFormula(""),
    ]).toEqual([true, false, false, false, false]);
  });

  it("works out arithmetic in the usual order, over the names it is given", () => {
    expect(value("=1 + 2 * 3")).toBe(7);
    expect(value("=(1 + 2) * 3")).toBe(9);
    expect(value("=2 ^ 3 ^ 2")).toBe(512);
    expect(value("=-2 ^ 2")).toBe(-4);
    expect(value("=10 % 4 + .5")).toBe(2.5);
    expect(value("=monthly * months", { monthly: 500000, months: 36 })).toBe(18_000_000);
    expect(formulaOf("=monthly * months + monthly").names).toEqual(["monthly", "months"]);
  });

  it("knows a few functions: min, max, round, floor, ceil, abs, sqrt and if", () => {
    expect(value("=min(3, 1, 2) + max(3, 1, 2)")).toBe(4);
    expect(value("=round(2.345, 2)")).toBe(2.35);
    expect(value("=round(2.5) + floor(2.9) + ceil(2.1) + abs(-1) + sqrt(16)")).toBe(13);
    expect(value("=if(guests > 4, 2, 1)", { guests: 5 })).toBe(2);
    expect(value("=if(guests >= 6, 2, 1)", { guests: 5 })).toBe(1);
    expect(value("=(a == b) + (a != b) + (a <= b) + (a < b)", { a: 1, b: 1 })).toBe(2);
    // Compound interest: what monthly savings come to.
    const saved = value("=round(m * ((1 + r / 1200) ^ n - 1) / (r / 1200))", {
      m: 500000,
      r: 3.5,
      n: 36,
    });
    expect(saved).toBe(18_949_864);
  });

  it("is no number where it has none: a name it was not given, a division by zero, too large", () => {
    expect(value("=a + 1")).toBeNaN();
    expect(value("=1 / 0")).toBeNaN();
    expect(value("=5 % 0")).toBeNaN();
    expect(value("=10 ^ 400")).toBeNaN();
    expect(value("=sqrt(-1)")).toBeNaN();
    // `if` reads only the side its test picks.
    expect(value("=if(n > 0, 10 / n, 0)", { n: 0 })).toBe(0);
    expect(numberOf("=a * 2", { a: 2 })).toBe(4);
    expect(numberOf(7, {})).toBe(7);
    expect(numberOf("seven", {})).toBeNaN();
    expect(numberOf("=)", {})).toBeNaN();
  });

  it("refuses what it cannot read, saying what is wrong", () => {
    expect(() => formulaOf("=")).toThrow(/is empty after its =/);
    expect(() => formulaOf("=1 +")).toThrow(/ends where a number or a name is expected/);
    expect(() => formulaOf("=(1 + 2")).toThrow(/has a \( that is not closed/);
    expect(() => formulaOf("=1 2")).toThrow(/has "2" after its end/);
    expect(() => formulaOf("=a * * b")).toThrow(/has "\*" where a number or a name is expected/);
    expect(() => formulaOf("=pow(2, 3)")).toThrow(/calls pow, which is not one of min, max, round/);
    expect(() => formulaOf("=round()")).toThrow(/gives round 0 values; it takes 1 to 2/);
    expect(() => formulaOf("=if(1, 2)")).toThrow(/gives if 2 values; it takes 3/);
    expect(() => formulaOf("=min")).toThrow(/calls min without \( \)/);
    expect(() => formulaOf(`=${"1+".repeat(90)}1`)).toThrow(/is longer than 160 characters/);
    expect(() => formulaOf(`=${"(".repeat(30)}1${")".repeat(30)}`)).toThrow(/is nested too deep/);
  });

  it("runs nothing: what is not arithmetic is refused as text, not looked up or called", () => {
    for (const text of [
      "=alert(1)",
      "=constructor.constructor('return 1')()",
      "=a.b",
      "=a[0]",
      "=`x`",
      "=1; 2",
      "=window",
      "=__proto__",
      "=달 * 3",
    ]) {
      const read = () => formulaOf(text).of({ a: 1 });
      // Either it does not read, or it is a name with no value: never a thing of the page's.
      try {
        expect(read(), text).toBeNaN();
      } catch (error) {
        expect((error as Error).message, text).toMatch(/formula|expected|not one of|after its end/);
      }
    }
    // A name is never read from what an object is born with: not as a value, not as a function.
    expect(formulaOf("=toString + constructor").of({})).toBeNaN();
    expect(() => formulaOf("=toString(1)")).toThrow(/calls toString, which is not one of/);
    expect(() => formulaOf("=constructor(1)")).toThrow(/calls constructor, which is not one of/);
    expect([isName("toString"), isName("constructor")]).toEqual([true, true]);
  });

  it("takes names of letters, digits and _, not a function's and not long ones", () => {
    expect([isName("monthly"), isName("m2"), isName("a_b"), isName("2m"), isName("min")]).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(isName("a".repeat(24))).toBe(true);
    expect(isName("a".repeat(25))).toBe(false);
    expect(isName("개월")).toBe(false);
  });

  it("keeps a formula it read, and forgets them all past its limit", () => {
    expect(formulaOf("=1 + 1")).toBe(formulaOf("=1 + 1"));
    for (let n = 0; n <= FORMULA.cached; n += 1) formulaOf(`=${n} + 1`);
    expect(formulaOf("=3 + 1").of({})).toBe(4);
  });
});

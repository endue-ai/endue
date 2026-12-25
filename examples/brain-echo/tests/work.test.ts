import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { workContext } from "../work.mjs";

/** The work of the brain contract's vector `name`: in a turn's context, or beside a tool's result. */
function work(name: string) {
  const file = new URL(`../../../specs/brain/v0/vectors/${name}.json`, import.meta.url);
  const { instance } = JSON.parse(readFileSync(file, "utf8"));
  return instance.work ?? instance.context.work;
}

describe("brain-echo and the folder a conversation works in (Desk ADR 0892)", () => {
  it("takes the contract's own examples", () => {
    expect(workContext(work("valid/turn-request-with-work"))).toBe(true);
    expect(workContext(work("valid/tool-result-request-opens-a-folder"))).toBe(true);
    expect(workContext(work("invalid/turn-request-work-without-access"))).toBe(false);
  });

  it("refuses a program that is not described as the contract says, and more than eight", () => {
    const some = work("valid/turn-request-with-work");
    const running = (programs: unknown) => workContext({ ...some, programs });
    const [one] = some.programs;
    expect(running([])).toBe(true);
    expect(running(Array(8).fill(one))).toBe(true);
    expect(running(Array(9).fill(one))).toBe(false);
    expect(running([{ ...one, minutes: -1 }])).toBe(false);
    expect(running([{ ...one, pid: 7 }])).toBe(false);
    expect(running([{ id: one.id, minutes: 1 }])).toBe(false);
  });
});

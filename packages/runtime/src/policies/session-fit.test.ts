import { describe, expect, it } from "vitest";
import type { Notice } from "../notify";
import { sizeOf, VALUE_MOST } from "../store-value";
import { fitting } from "./session-fit";

const notice = (n: number, title = `Notice ${n}`): Notice => ({
  id: `desk-${n}`,
  caller: "desk",
  title,
  level: "info",
  at: n,
  time: 1_766_600_000_000 + n,
  held: false,
});
/** A record as the session writes it, with its notices oldest first. */
const record = (notices: Notice[], windows = "win") => ({
  version: 1 as const,
  files: [{ path: "~/a.md", app: "example.notes" }],
  focused: "example.notes",
  notices,
  parts: { shell: { shows: [windows] } },
});
const ids = (kept: { notices: readonly Notice[] }) => kept.notices.map((n) => n.id);
/** `count` notices whose record is exactly `size` bytes: the newest one's title is made to fit. */
function exactly(size: number, count = 200) {
  const notices = Array.from({ length: count }, (_, n) => notice(n, "n".repeat(300)));
  const last = notices.at(-1) as Notice;
  const short = size - sizeOf(record(notices));
  if (short + 300 < 0) throw new Error("the other notices leave no room");
  last.title = "n".repeat(300 + short);
  const made = record(notices);
  if (sizeOf(made) !== size) throw new Error(`made ${sizeOf(made)} bytes`);
  return made;
}

describe("the session record within what the store takes", () => {
  it("stays as it is while it fits, to the very byte", () => {
    for (const fits of [record([]), record([notice(1)]), exactly(VALUE_MOST, 150)])
      expect(fitting(fits)).toBe(fits);
  });

  it("leaves out the oldest notice, and only that, once it is a byte too long", () => {
    const long = exactly(VALUE_MOST + 1, 150);
    const kept = fitting(long);
    expect(ids(kept)).toEqual(ids(long).slice(1));
    expect(sizeOf(kept)).toBeLessThanOrEqual(VALUE_MOST);
    // The desk's own history is not touched, and all the rest is saved as it was.
    expect(long.notices).toHaveLength(150);
    expect(kept).toEqual({ ...long, notices: long.notices.slice(1) });
  });

  it("keeps the newest of a long history, oldest first, and wastes no room for one more", () => {
    const all = Array.from({ length: 1000 }, (_, n) => notice(n, "n".repeat(300)));
    const kept = fitting(record(all));
    expect(ids(kept)).toEqual(ids(record(all)).slice(-kept.notices.length));
    expect(sizeOf(kept)).toBeLessThanOrEqual(VALUE_MOST);
    expect(sizeOf(kept) + sizeOf(all[0]) + 1).toBeGreaterThan(VALUE_MOST);
  });

  it("counts bytes, not letters: a Korean one takes three", () => {
    const all = Array.from({ length: 200 }, (_, n) => notice(n, "알림".repeat(80)));
    expect(JSON.stringify(record(all)).length).toBeLessThan(VALUE_MOST);
    const kept = fitting(record(all));
    expect(kept.notices.length).toBeLessThan(200);
    expect(ids(kept).at(-1)).toBe("desk-199");
    expect(sizeOf(kept)).toBeLessThanOrEqual(VALUE_MOST);
  });

  it("leaves out a notice too long by itself and keeps those around it", () => {
    const all = [notice(1), notice(2, "n".repeat(VALUE_MOST)), notice(3)];
    expect(ids(fitting(record(all)))).toEqual(["desk-1", "desk-3"]);
    const newest = [notice(1), notice(2), notice(3, "n".repeat(VALUE_MOST))];
    expect(ids(fitting(record(newest)))).toEqual(["desk-1", "desk-2"]);
  });

  it("gives the windows their room first, and keeps no notice where they take it all", () => {
    // The windows leave room for one notice, to the byte.
    const windows = "w".repeat(VALUE_MOST - sizeOf(record([notice(2)], "")));
    const one = fitting(record([notice(1), notice(2)], windows));
    expect(ids(one)).toEqual(["desk-2"]);
    expect(sizeOf(one)).toBe(VALUE_MOST);
    // Too long without a notice too: the store refuses it, and the desk says so (`unsaved.ts`).
    const over = record([notice(1)], "w".repeat(VALUE_MOST));
    expect(fitting(over)).toEqual({ ...over, notices: [] });
  });
});

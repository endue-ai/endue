import { describe, expect, it } from "vitest";
import { clip, LIST_BYTES, listHelpers } from "./delegation-list";
import type { Helper, HelperState } from "./delegation-tasks";

function row(
  batch: string,
  n: number,
  state: HelperState,
  text = "",
  task = "Read the notes",
): Helper {
  return {
    id: `${batch}-${n}`,
    batch,
    n,
    name: "Mina",
    agent: "ag_mina",
    source: "endue",
    state,
    task,
    text,
  } as Helper;
}

const size = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

describe("the helpers listing", () => {
  it("lists a night of long Korean answers inside what a brain reads, and says what it left out", () => {
    const long = "밤사이 정리한 결과입니다. ".repeat(140);
    const rows = Array.from({ length: 56 }, (_, i) =>
      row(
        `batch-${56 - Math.floor(i / 2)}`,
        (i % 2) + 1,
        i % 7 === 0 ? "failed" : "done",
        long,
        "작업 ".repeat(90),
      ),
    );
    const listing = listHelpers(rows, {});
    expect(size(listing)).toBeLessThan(16_000);
    expect(size(listing.tasks)).toBeLessThanOrEqual(LIST_BYTES + listing.tasks.length);
    expect(listing.total).toBe(56);
    expect(listing.states).toEqual({ done: 48, failed: 8 });
    expect(listing.tasks[0]?.id).toBe("batch-56-1");
    expect(listing.tasks[0]?.text?.endsWith("…")).toBe(true);
    expect(Array.from(listing.tasks[0]?.task ?? "").length).toBeLessThanOrEqual(101);
    expect((listing.older ?? 0) + listing.tasks.length).toBe(56);
    const named = (listing.olderBatches ?? []).reduce((sum, b) => sum + b.tasks, 0);
    expect(named).toBe(listing.older);
    expect(listing.note).toMatch(/batch/);
  });

  it("lists every task with no older count when they fit, and leaves an empty answer out", () => {
    const listing = listHelpers(
      [row("batch-2", 1, "running"), row("batch-1", 1, "done", "Found it.")],
      {},
    );
    expect(listing.tasks.map((t) => [t.id, t.text])).toEqual([
      ["batch-2-1", undefined],
      ["batch-1-1", "Found it."],
    ]);
    expect(listing.older).toBeUndefined();
    expect(listing.olderBatches).toBeUndefined();
  });

  it("keeps the first task even when it alone is past the budget", () => {
    const listing = listHelpers(
      [row("b", 1, "done", "x".repeat(LIST_BYTES * 2), "y".repeat(LIST_BYTES))],
      {},
    );
    expect(listing.tasks).toHaveLength(1);
  });

  it("reads a batch's answers longer and one task whole by id", () => {
    const whole = "답".repeat(3_000);
    const rows = [
      row("batch-1", 1, "done", whole),
      row("batch-1", 2, "done", "Short."),
      row("batch-2", 1, "done"),
    ];
    const batch = listHelpers(rows, { batch: "batch-1" });
    expect(batch.tasks.map((t) => t.id)).toEqual(["batch-1-1", "batch-1-2"]);
    expect(Array.from(batch.tasks[0]?.text ?? "")).toHaveLength(1_501);
    expect(batch.tasks[1]?.text).toBe("Short.");
    expect(batch.note).toMatch(/id/);
    expect(listHelpers(rows, { batch: "batch-2" }).note).toBeUndefined();
    expect(listHelpers(rows, { id: "batch-1-1" }).tasks[0]?.text).toBe(whole);
    expect(listHelpers(rows, { id: "nope" }).tasks).toEqual([]);
  });

  it("names local runs Eris started directly by id, not in a batch line", () => {
    const local = { ...row("", 0, "done", "ok"), id: "run_1" };
    const rows = [
      ...Array.from({ length: 80 }, (_, i) => row(`batch-${80 - i}`, 1, "done", "z".repeat(150))),
      local,
    ];
    const listing = listHelpers(rows, {});
    expect(listing.olderBatches?.some((b) => b.batch === "")).toBe(false);
    expect(listing.tasks.every((t) => t.id !== "run_1" || t.batch === undefined)).toBe(true);
  });
});

describe("clip", () => {
  it("cuts by code point so emoji and Korean stay whole, and trims around the cut", () => {
    expect(clip("  안녕하세요  ", 10)).toBe("안녕하세요");
    expect(clip("😀😀😀", 2)).toBe("😀😀…");
    expect(clip("ab   cd", 3)).toBe("ab…");
    expect(clip("", 3)).toBe("");
  });
});

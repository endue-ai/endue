// The lists kept within the store's size (the history, the agents' audit list): the newest entries
// that fit, found by writing each entry out once.
import { expect, it, vi } from "vitest";
import { auditKey, createLog } from "../ui/features/audit/log.js";
import { addHistory, fitting } from "../ui/history.js";

const LIMIT = 60 * 1024;
const sql = `select '${"x".repeat(1800)}'`;

/** The store's values, and how many characters `work` wrote out as JSON. */
async function stringified(work: (bridge: never, store: Map<string, unknown>) => Promise<unknown>) {
  const store = new Map<string, unknown>();
  const call = async (method: string, { key, value }: { key: string; value?: unknown }) =>
    method === "store.get" ? { value: store.get(key) } : void store.set(key, value);
  const real = JSON.stringify;
  let chars = 0;
  const spy = vi.spyOn(JSON, "stringify").mockImplementation((value: unknown) => {
    const text = real(value);
    chars += text.length;
    return text;
  });
  await work({ call } as never, store);
  spy.mockRestore();
  return { store, chars };
}

it("the history that fits is found by writing each entry out once", async () => {
  const entries = Array.from({ length: 400 }, (_, n) => ({
    at: String(n),
    sql,
    ms: 1,
    ok: true,
    summary: "1 row",
  }));
  const { store, chars } = await stringified((bridge) => addHistory(bridge, "c-1", entries, 400));
  const list = store.get("history:c-1") as typeof entries;
  expect(list[0]?.at).toBe("399");
  expect(JSON.stringify(list).length).toBeLessThanOrEqual(LIMIT);
  expect(JSON.stringify([...list, entries[0]]).length).toBeGreaterThan(LIMIT);
  expect(chars).toBeLessThan(LIMIT * 2);
});

it("the audit list that fits is found by writing each entry out once", async () => {
  const entry = {
    at: "",
    caller: "agent:x",
    command: "endue.database.query",
    statement: sql,
    rows: 1,
    asked: false,
    allowed: null,
    outcome: "ran" as const,
  };
  const { store, chars } = await stringified((bridge) =>
    createLog(bridge).add(
      "c-1",
      Array.from({ length: 200 }, () => entry),
    ),
  );
  const list = store.get(auditKey("c-1")) as unknown[];
  expect(JSON.stringify(list).length).toBeLessThanOrEqual(LIMIT);
  expect(chars).toBeLessThan(LIMIT * 2);
});

it("fits to the character, and keeps one whatever its size", () => {
  const list = ["a", "bc", "def"];
  const whole = JSON.stringify(list).length;
  expect(fitting(list, whole)).toEqual(list);
  expect(fitting(list, whole - 1)).toEqual(["a", "bc"]);
  expect(fitting(list, 1)).toEqual(["a"]);
  expect(fitting([], 1)).toEqual([]);
});

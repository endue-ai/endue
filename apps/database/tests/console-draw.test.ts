// How often a console is drawn: a session's change draws only its own buffer, once with what comes
// right after it, the rows' order is worked out once for the same question, and the surface state is
// sent once for what it holds.
import { describe, expect, it } from "vitest";
import { addRow, emptyChanges, targetOf } from "../ui/edit/pending.js";
import { createRowsClient } from "../ui/grid/rows-client.js";
import { createSurfaceState } from "../ui/surface-state.js";
import type { Script } from "./harness";
import { script as base, run, sessionOf, shop } from "./session-helpers";

const script: Script = (sql, who) =>
  sql === "select n from big"
    ? { rows: [["n"], ...Array.from({ length: 5000 }, (_, i) => [String(i + 1)])] }
    : base(sql, who);

describe("a console's draws", () => {
  it("a page of rows is drawn at most twice: as it is asked for and as it comes", async () => {
    const m = await shop({ script });
    await run(m, "select n from big");
    const before = m.view.consoles.length;
    await m.app.page({ rows: "next" });
    await m.settle();
    const drawn = m.view.consoles.length - before;
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThanOrEqual(2);
    expect(m.shown()?.session?.state).toBe("idle");
  });

  it("a session of a console that is not on screen draws nothing, and its state shows with it", async () => {
    const m = await shop({ script });
    await run(m, "begin");
    const first = sessionOf(m, "begin") ?? "";
    const id = m.shown()?.id;
    await m.host.command("endue.database.new-console", { connection: "Shop" });
    await m.settle();
    const before = m.view.consoles.length;
    m.host.emit({ event: "db.closed", data: { sessionId: first, reason: "io" } });
    await m.settle();
    expect(m.view.said.at(-1)).toMatch(/lost/iu);
    expect(m.view.consoles.length - before).toBe(0);
    await m.host.command("desk.buffers.show", { buffer: id });
    expect(m.shown()?.session?.state).toBe("lost");
  });
});

describe("the rows' order", () => {
  const count = 500;
  let read = 0;
  const rows = Array.from({ length: count }, (_, i) =>
    Object.defineProperty([] as (string | null)[], 0, {
      get: () => {
        read++;
        return String((i * 7) % count);
      },
    }),
  );
  const set = { columns: ["n"], rows, truncated: false };
  const ask = {
    numeric: [true],
    sort: [{ column: 0, direction: "desc" as const }],
    filters: [],
    text: "",
    search: [0],
  };

  it("is worked out once for the same rows and question, again for another or a pending change", () => {
    const client = createRowsClient(undefined);
    const first = client.order(set, null, ask);
    expect(read).toBeGreaterThanOrEqual(count);
    read = 0;
    expect(client.order(set, emptyChanges(), { ...ask })).toBe(first);
    expect(read).toBe(0);
    expect(client.order(set, null, { ...ask, sort: [] })).not.toEqual(first);
    const changes = emptyChanges();
    const { target } = targetOf(
      "sqlite",
      { schema: "", name: "t" },
      ["n"],
      [{ name: "n", type: "INTEGER", primary: true }],
    );
    if (target) addRow(changes, target, set);
    read = 0;
    client.order(set, changes, ask);
    expect(read).toBeGreaterThanOrEqual(count);
  });

  it("the worker is asked once, and a failure is asked again", async () => {
    const asked: { id: number }[] = [];
    const worker = { postMessage: (m: { id: number }) => asked.push(m) } as unknown as Worker;
    const client = createRowsClient(() => worker, 10);
    const answer = (data: object) => worker.onmessage?.({ data } as MessageEvent);
    const broken = client.order(set, null, ask);
    answer({ id: asked.at(-1)?.id, error: "no" });
    await expect(broken).rejects.toThrow("no");
    const waiting = client.order(set, null, ask);
    expect(client.order(set, null, ask)).toBe(waiting);
    answer({ id: asked.at(-1)?.id, order: Int32Array.from([1, 0]) });
    expect(await waiting).toEqual([1, 0]);
    expect(client.order(set, null, ask)).toEqual([1, 0]);
    expect(asked).toHaveLength(2);
  });
});

describe("the surface state", () => {
  it("is sent when it differs from what was sent last; an empty list is left out", () => {
    const sent: unknown[] = [];
    const keep = createSurfaceState({ set: (value) => void sent.push(value) });
    keep({ current: null, expanded: [] }, { consoles: [], panels: [] });
    keep({ current: null, expanded: [] }, { consoles: [], panels: [] });
    keep({ current: "c-pg", expanded: [] }, { consoles: [{ id: "c-pg" }], panels: [] });
    keep({ current: "c-pg", expanded: [] }, { consoles: [{ id: "c-pg" }], panels: [] });
    expect(sent).toEqual([
      { current: null, expanded: [] },
      { current: "c-pg", expanded: [], consoles: [{ id: "c-pg" }] },
    ]);
  });
});

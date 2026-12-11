// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { $$, mount, view } from "./harness";
import { family, STARTED } from "./stopping";

const ERIS = { caller: "agent:eris" };

describe("the record of stops", () => {
  it("every stop is in the record with its asker and outcome", async () => {
    const window = await mount({ computer: family() });
    const { stops } = window.app;
    // The person stops a server; Eris stops the cache; a refused stop; a cancelled one.
    void stops.open([{ pid: 900, started: STARTED }]);
    void stops.confirm();
    await window.pass(6_000);
    stops.cancel();
    const cache = window.invoke(
      "endue.ports.stop",
      { pid: 800, started: "2026-11-29T07:59:30" },
      ERIS,
    );
    await window.settle();
    void stops.confirm();
    await window.pass(6_000);
    await cache;
    stops.cancel();
    await stops.open([{ pid: 1, started: "2026-11-25T09:27:53" }]);
    stops.cancel();
    const cancelled = window.invoke(
      "endue.ports.stop",
      { pid: 810, started: "2026-11-28T21:14:09" },
      ERIS,
    );
    await window.settle();
    stops.cancel();
    await cancelled.catch(() => {});

    const records = stops.records();
    expect(records.map(({ asker, way, outcome }) => [asker, way, outcome])).toEqual([
      ["agent:eris", "gentle", "cancelled"],
      ["person", "gentle", "refused"],
      ["agent:eris", "gentle", "stopped"],
      ["person", "gentle", "stopped"],
    ]);
    expect(records[1]).toMatchObject({ reason: "init" });
    expect(records[2]?.processes).toEqual([
      {
        ...{ pid: 800, name: "cache-server", ports: [6379] },
        command: "/usr/local/bin/cache-server --port 6379 --auth-token •••",
      },
    ]);
    for (const record of records) expect(Number.isNaN(Date.parse(record.at))).toBe(false);
    // Kept in the app's store, and written to its log.
    expect((window.kept() as { stops: unknown[] }).stops).toEqual(records);
    expect(window.logs.filter(({ message }) => message === "stop")).toHaveLength(4);

    view("stopped");
    const rows = $$("#stopped li");
    expect(rows).toHaveLength(4);
    expect(rows[0]?.textContent).toMatch(/eris/i);
    expect(rows[2]?.textContent).toContain("6379");
    expect($$("#stopped")[0]?.textContent).not.toContain("s3cr3t");
    expect(JSON.stringify(window.logs)).not.toContain("s3cr3t");
    window.close();
  });
});

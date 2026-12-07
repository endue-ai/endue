// A pass of the schema cache signs in once (ADR 0320): its statements share one short session, which
// closes however the pass ends.
import { expect, it, vi } from "vitest";
import { type Mounted, mount, SAVED, type Script } from "./harness";
import { catalogScript, kindOf, shop } from "./pg-catalog";
import { closed, made } from "./session-helpers";

/** The app over the shop's catalog; its reading of the indexes answers `odd` when given. */
const mounted = (odd?: ReturnType<Script>) => {
  const answers = catalogScript(() => shop());
  return mount({
    store: { connections: SAVED },
    script: (sql, who) => (odd && kindOf(sql) === "indexes" ? odd : answers(sql, who)),
  });
};
/** The statements of each session that ran, and how many sessions closed. */
const sessions = (m: Mounted) => [m.sessions().map((sqls) => sqls.length), closed(m).length];
const reload = (m: Mounted) =>
  m.host.command("endue.database.reload-schema", { connection: "Shop" });

it("a pass of twelve statements signs in once and closes its session", async () => {
  const m = await mounted();
  await reload(m);
  await m.settle();
  expect(sessions(m)).toEqual([[12], 1]);
  // The next one is a session of its own.
  await reload(m);
  await m.settle();
  expect(sessions(m)).toEqual([[12, 12], 2]);
});

it("a pass that fails half-way closes its session", async () => {
  const m = await mounted({ error: "permission denied for pg_index", code: "42501" });
  await expect(reload(m)).rejects.toThrow("permission denied");
  await m.settle();
  expect(m.sessions().flat().map(kindOf).at(-1)).toBe("indexes");
  expect(sessions(m)).toEqual([[5], 1]);
});

it("a pass cancelled half-way cancels its statement and closes its session", async () => {
  const m = await mounted({ waits: true });
  const done = reload(m).then(
    () => "read",
    () => "stopped",
  );
  await vi.waitFor(() => expect(sessions(m)).toEqual([[5], 0]));
  await m.host.command("endue.database.cancel");
  expect(await done).toBe("stopped");
  expect(made(m, "db.cancel")).toHaveLength(1);
  expect(sessions(m)).toEqual([[5], 1]);
});

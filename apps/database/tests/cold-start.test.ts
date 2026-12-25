// The app opened by what it is asked: a file or a command comes while the saved connections are still
// being read (or wakes a page that was put to sleep, ADR 0134).
import { expect, it } from "vitest";
import { type Mounted, mount, SAVED } from "./harness";

const names = (m: Mounted) => (m.store.connections as { name: string }[]).map((c) => c.name);
const file = (path: string) => ({ buffer: `file:${path}`, path });

it("a SQLite file that opens the app joins the saved connections", async () => {
  const m = await mount({
    store: { connections: SAVED },
    early: (host) => host.command("desk.files.visit", file("/data/app.sqlite")),
  });
  expect(names(m)).toEqual(["Notes", "Shop", "app.sqlite"]);
  expect(m.shown()).toMatchObject({ id: "file:/data/app.sqlite", kind: "console" });
});

it("one that is a saved connection already opens that connection", async () => {
  const m = await mount({
    store: { connections: [...SAVED, { ...SAVED[0], id: "c-app", name: "App", file: "/app.db3" }] },
    early: (host) => host.command("desk.files.visit", file("/app.db3")),
  });
  expect(names(m)).toEqual(["Notes", "Shop", "App"]);
  expect(m.shown()).toMatchObject({ id: "file:/app.db3", connection: "c-app" });
});

it("two files opened at once both join them", async () => {
  const m = await mount({
    store: { connections: SAVED },
    early: (host) =>
      Promise.all([
        host.command("desk.files.visit", file("/one.sqlite")),
        host.command("desk.files.visit", file("/two.sqlite")),
      ]),
  });
  expect(names(m).toSorted()).toEqual(["Notes", "Shop", "one.sqlite", "two.sqlite"]);
});

it("a file there is no room for changes nothing", async () => {
  const full = Array.from({ length: 200 }, (_, i) => ({
    ...SAVED[0],
    id: `c-${i}`,
    name: `Notes ${i}`,
    file: `/${"long".repeat(60)}/${i}.db`,
  }));
  const m = await mount({
    store: { connections: full },
    early: (host) =>
      host.command("desk.files.visit", file("/data/app.sqlite")).catch((e: Error) => e.message),
  });
  expect(m.early).toMatch(/Too many connections/u);
  expect(names(m)).toHaveLength(200);
  expect(await m.host.invoke("endue.database.connections")).toHaveLength(200);
});

it("a .sql file runs on the connection it ran on last, without a question", async () => {
  const m = await mount({
    store: { connections: SAVED, "sql-files": [{ path: "~/report.sql", connection: "c-lite" }] },
    handlers: { "fs.read": () => ({ data: "select 1;", size: 9, eof: true }) as never },
    early: (host) => host.command("desk.files.visit", file("~/report.sql")),
  });
  expect(m.picks).toEqual([]);
  expect(m.shown()).toMatchObject({ id: "file:~/report.sql", connection: "c-lite" });
});

it("a command that names a connection finds it", async () => {
  const m = await mount({
    store: { connections: SAVED },
    early: (host) => host.command("endue.database.console", { connection: "Shop" }),
  });
  expect(m.early).toBe("Shop");
  expect(m.shown()).toMatchObject({ connection: "c-prod" });
});

it("an agent hears of every saved connection", async () => {
  const m = await mount({
    store: { connections: SAVED },
    early: (host) => host.invoke("endue.database.connections"),
  });
  expect(m.early).toMatchObject([{ name: "Notes" }, { name: "Shop" }]);
});

it("a file that wakes the app opens beside the consoles it had", async () => {
  const before = await mount({ store: { connections: SAVED } });
  await before.host.command("endue.database.console", { connection: "Shop" });
  await before.settle();
  const m = await mount({
    store: before.store,
    state: before.host.state,
    early: (host) => host.command("desk.files.visit", file("/data/app.sqlite")),
  });
  expect(names(m)).toEqual(["Notes", "Shop", "app.sqlite"]);
  await m.host.command("endue.database.consoles").catch(() => {});
  expect(m.picks.at(-1)?.items.map((item) => item.label)).toEqual(["Shop", "app.sqlite"]);
  expect(m.shown()).toMatchObject({ id: "file:/data/app.sqlite" });
});

it("the form of a first connection shows only when none is saved", async () => {
  const opened = (saved: unknown[]) =>
    mount({
      store: { connections: saved },
      early: (host) => host.command("endue.database.console").catch(() => {}),
    });
  const first = await opened([]);
  expect(first.view.forms.map((form) => form?.mode)).toEqual(["new"]);
  const kept = await opened(SAVED);
  expect(kept.view.forms).toEqual([]);
  expect(kept.picks[0]?.items.map((item) => item.label)).toEqual(["Notes", "Shop"]);
});

// @vitest-environment jsdom
// What a burst costs: a sync of many messages, a run of arrow keys, a list drawn again.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Item, StubError } from "../../../packages/bridge/src/index";
import type { Row } from "../ui/present.js";
import { createView } from "../ui/view.js";
import { ACCOUNT, type Mounted, message, mount, SOURCE } from "./harness";
import { say } from "./say";

const LUNCH = `${ACCOUNT}#t-lunch`;
const mail = (id: string, receivedAt: string, unread = true) =>
  message({
    id,
    title: id,
    updatedAt: receivedAt,
    from: { email: "a@b.co" },
    receivedAt,
    unread,
  });
const many = (n: number, day: string) =>
  Array.from({ length: n }, (_, i) =>
    mail(`s-${i}`, `${day}T00:${String(i % 60).padStart(2, "0")}:00Z`),
  );
const changed = (host: Mounted["host"], items: Item[]) =>
  host.emit({
    event: "data.changed",
    data: {
      subscriptionId: "dsub-1",
      changes: items.map((item) => ({ change: "upserted", item })),
    },
  });
const inboxCount = (view: Mounted["view"]) => view.navs.at(-1)?.mailboxes[0]?.count;

afterEach(() => vi.useRealTimers());

describe("a sync of many messages", () => {
  it("redraws the list once, leaves the reader alone, and asks the index nothing", async () => {
    const { app, host, view, params, settle } = await mount({
      settings: { "mark-read": "never", notify: false },
    });
    await app.activate(LUNCH);
    await settle();
    const before = {
      lists: view.lists.length,
      readers: view.readers.length,
      queries: params("data.query").length,
    };
    const items = many(200, "2026-10-29");
    changed(host, items.slice(0, 120));
    changed(host, items.slice(120));
    await settle();
    expect(view.shown()).toHaveLength(203);
    expect(view.lists.length - before.lists).toBe(1);
    expect(view.readers.length - before.readers).toBe(0);
    expect(params("data.query").length - before.queries).toBe(0);
    expect(inboxCount(view)).toBe("202");
  });

  it("counts mail read, moved and removed without asking again", async () => {
    const { host, index, view, params, settle } = await mount();
    const asked = params("data.query").length;
    changed(host, [
      mail("new", "2026-10-30T00:30:00Z"),
      { ...mail("junk", "2026-10-30T00:31:00Z"), raw: { mailbox: "junk" } },
    ]);
    await settle();
    expect(inboxCount(view)).toBe("3");
    changed(host, [mail("new", "2026-10-30T00:30:00Z", false)]);
    index.remove(SOURCE, "m-lunch");
    await settle();
    expect(inboxCount(view)).toBe("1");
    expect(params("data.query")).toHaveLength(asked);
  });

  it("leaves mail older than the pages loaded to its page", async () => {
    const { app, host, index, view, settle } = await mount({ init: { "endue.mail.page": 2 } });
    const older = many(40, "2026-09-01");
    for (const item of older) index.items.set(item.id, item);
    const lists = view.lists.length;
    changed(host, older);
    await settle();
    expect(view.shown()).toHaveLength(2);
    expect(view.lists).toHaveLength(lists);
    await app.more();
    expect(view.lists.at(-1)?.rows.length).toBeGreaterThan(2);
  });

  it("redraws the reader for the message it shows", async () => {
    const { app, host, index, view, settle } = await mount({ settings: { "mark-read": "never" } });
    await app.activate(LUNCH);
    await settle();
    const readers = view.readers.length;
    const lunch = index.items.get(`${ACCOUNT}/m-lunch`) as Item;
    changed(host, [structuredClone(lunch)]);
    await settle();
    expect(view.readers).toHaveLength(readers);
    changed(host, [{ ...lunch, title: "Dinner today?" }]);
    await settle();
    expect(view.readers).toHaveLength(readers + 1);
    expect(view.readers.at(-1)?.message.title).toBe("Dinner today?");
  });
});

describe("keeping the place", () => {
  const saves = (params: Mounted["params"]) =>
    params("store.set").filter((p) => (p as { key: string }).key === "view");

  it("saves once for a run of arrow keys, with the last row", async () => {
    vi.useFakeTimers();
    const { app, params, store } = await mount({ items: many(30, "2026-10-29") });
    for (let i = 0; i < 20; i++) await app.key("ArrowDown");
    expect(saves(params)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(saves(params)).toHaveLength(1);
    expect(store.view).toMatchObject({ selected: `${ACCOUNT}#s-10` });
    await app.key("ArrowDown");
    await app.key("ArrowUp");
    await vi.advanceTimersByTimeAsync(1000);
    expect(saves(params)).toHaveLength(1);
  });

  it("saves what waits before the desk unloads the surface", async () => {
    const { app, host, store } = await mount();
    await app.key("ArrowDown");
    expect(await host.surfaceState()).toEqual({});
    expect(store.view).toMatchObject({ selected: LUNCH });
  });

  it("says when the drafts are not saved", async () => {
    const { host, view, settle } = await mount({
      handlers: {
        "store.set": () => {
          throw new StubError("invalid_params", "value is 70000 bytes; the limit is 65536");
        },
      },
    });
    await host.command("endue.mail.compose", { to: "a@b.co", body: "x".repeat(70_000) });
    await settle();
    expect(view.statuses.at(-1)).toMatchObject({
      title: "Your drafts are not saved.",
      error: { message: expect.stringContaining("the limit is 65536") },
    });
  });
});

describe("the list on the page", () => {
  it("keeps the rows that say the same when the selection moves or one row changes", () => {
    const html = readFileSync(resolve(import.meta.dirname, "../ui/index.html"), "utf8");
    document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
    const view = createView(document, {} as never, { t: say, language: () => "en" });
    const rows = Array.from(
      { length: 5 },
      (_, i): Row => ({
        id: `t${i}`,
        title: `Title ${i}`,
        people: "Mina",
        time: "2026-10-30T00:00:00Z",
        snippet: "",
        unread: 0,
        flagged: false,
        count: 1,
        draft: false,
        attachments: false,
        invitation: false,
      }),
    );
    const state = { more: false, loading: false, empty: "" };
    const shown = () => [...document.querySelectorAll<HTMLElement>("#list [role=option]")];
    view.list(rows, "t0", state);
    const first = shown();
    first[0]?.focus();
    view.list(rows, "t1", state);
    expect(shown()).toEqual(first);
    expect(document.activeElement).toBe(first[0]);
    expect(first.map((row) => row.getAttribute("aria-selected"))).toEqual(
      rows.map((row) => String(row.id === "t1")),
    );
    view.list([{ ...(rows[0] as Row), unread: 1 }, ...rows.slice(1)], "t1", state);
    expect(shown()[0]).not.toBe(first[0]);
    expect(shown()[0]?.className).toContain("is-unread");
    expect(shown().slice(1)).toEqual(first.slice(1));
  });
});

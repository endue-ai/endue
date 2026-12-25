// Her work's islands as the desk shows them (ADR 0800): which lines of her work are islands, what
// each card says, and when an ended one goes.
import { describe, expect, it } from "vitest";
import type { Helper } from "../eris/delegation";
import { emptyState } from "../shell/state";
import { helper, row, task, tr, win } from "./fixtures";
import { islandsOf, LINGER_MS, nextChange, waitingWindows } from "./model";

function desk(windows: string[] = [], owned: Record<string, number> = {}) {
  const s = emptyState("en");
  return {
    ...s,
    wm: { ...s.wm, windows: { [s.wm.here]: windows.map((id) => win(id)) }, ids: windows },
    islands: {
      ...s.islands,
      owned: Object.fromEntries(Object.entries(owned).map(([id, line]) => [id, { line }])),
    },
  };
}

describe("her work's islands", () => {
  it("makes an island of a line with a window of its own, a row per place that works in it", () => {
    const s = {
      ...desk(["notes", "browser"], { browser: 1 }),
      erisTasks: [
        task(1, [row("browser", "working", { title: "Open the pricing page" })], {
          plan: { total: 4, done: 1 },
        }),
      ],
    };
    const [island, ...rest] = islandsOf(s, tr, 2_000);
    expect(rest).toEqual([]);
    expect(island).toMatchObject({
      line: 1,
      n: 1,
      task: 1,
      title: "request 1",
      group: "running",
      status: "running",
      progress: { done: 1, total: 4 },
      windows: ["browser"],
    });
    expect(island?.summary.working).toBe(true);
    expect(island?.rows).toEqual([
      {
        key: "app:browser",
        kind: "app",
        who: "browser",
        what: "Open the pricing page",
        state: "working",
        windows: ["browser"],
        provider: "browser",
      },
    ]);
  });

  it("is no island while the line only asked the desk's tools and opened nothing", () => {
    const s = { ...desk(["notes"]), erisTasks: [task(1, [row("desk", "done")])] };
    expect(islandsOf(s, tr, 2_000)).toEqual([]);
  });

  it("makes an island of work handed to an agent, with no window yet", () => {
    const s = {
      ...desk(["notes"]),
      erisTasks: [task(1, [], { state: "done" as const, endedAt: 500, batches: ["b1"] })],
      helpers: [helper("h1")],
    };
    const [island] = islandsOf(s, tr, 2_000);
    expect(island).toMatchObject({ group: "handed", status: "handed", windows: [] });
    expect(island?.rows).toEqual([
      {
        key: "handed:h1",
        kind: "agent",
        who: "Claude Code",
        what: "Compare the three price pages",
        state: "working",
        windows: [],
        view: "local:claude",
        agent: "claude",
      },
    ]);
  });

  it("lists what waits for the person first, and says which of its windows wait", () => {
    const s = {
      ...desk(["notes", "browser", "mail"], { browser: 1, mail: 2 }),
      erisTasks: [
        task(1, [row("browser", "working")]),
        task(2, [row("mail", "needs", { title: "Send the summary" })], {
          state: "waiting" as const,
        }),
      ],
    };
    const islands = islandsOf(s, tr, 2_000);
    expect(islands.map((i) => [i.line, i.status])).toEqual([
      [2, "waiting"],
      [1, "running"],
    ]);
    expect(islands[0]?.summary.tone).toBe("warning");
    expect(islands[0]?.rows[0]).toMatchObject({ state: "waiting", windows: ["mail"] });
    expect(waitingWindows(s, 2, ["mail"])).toEqual(["mail"]);
    expect(waitingWindows(s, 1, ["browser"])).toEqual([]);
  });

  it("gives a window no place of the line works in a row of its own, by its title", () => {
    const s = {
      ...desk(["notes", "sheet"], { sheet: 1 }),
      erisTasks: [task(1, [], { state: "done" as const, endedAt: 500 })],
    };
    const [island] = islandsOf(s, tr, 2_000, (id) => `Title of ${id}`);
    expect(island?.status).toBe("done");
    expect(island?.rows).toEqual([
      {
        key: "window:sheet",
        kind: "window",
        who: "Title of sheet",
        what: "",
        state: "done",
        windows: ["sheet"],
      },
    ]);
  });

  it("keeps an ended island while it has windows, and a minute longer without any", () => {
    const ended = task(1, [row("mail", "failed", { message: "No network" })], {
      state: "failed" as const,
      endedAt: 10_000,
    });
    const withWindow = { ...desk(["notes", "mail"], { mail: 1 }), erisTasks: [ended] };
    expect(islandsOf(withWindow, tr, 10_000 + LINGER_MS * 5)).toHaveLength(1);
    const without = { ...desk(["notes"]), erisTasks: [ended] };
    const [island] = islandsOf(without, tr, 10_000 + LINGER_MS - 1);
    expect(island).toMatchObject({ status: "failed", group: "ended" });
    expect(island?.progress).toBeUndefined();
    expect(islandsOf(without, tr, 10_000 + LINGER_MS)).toEqual([]);
    // The desk draws again when it goes.
    expect(nextChange(without, 12_000)).toBe(10_000 + LINGER_MS);
    expect(nextChange(without, 10_000 + LINGER_MS)).toBeUndefined();
  });

  it("keeps an island a minute after its handed work ended, however long after her turn", () => {
    const s = {
      ...desk(["notes"]),
      erisTasks: [task(1, [], { state: "done" as const, endedAt: 500, batches: ["b1"] })],
      helpers: [helper("h1", { state: "done" as const, endedAt: 200_000 })],
    };
    expect(islandsOf(s, tr, 200_000 + LINGER_MS - 1)).toMatchObject([{ status: "done" }]);
    expect(islandsOf(s, tr, 200_000 + LINGER_MS)).toEqual([]);
    expect(nextChange(s, 200_000)).toBe(200_000 + LINGER_MS);
    // While the work goes, nothing changes by time alone.
    const going = { ...s, helpers: [helper("h1")] };
    expect(nextChange(going, 200_000)).toBeUndefined();
  });

  it("says an island partly failed when a handed piece failed and another ended well", () => {
    const line = [task(1, [], { state: "done" as const, endedAt: 500, batches: ["b1"] })];
    const ended = (helpers: Helper[]) => ({ ...desk(["notes"]), erisTasks: line, helpers });
    const done = helper("h1", { state: "done" as const, endedAt: 900 });
    const failed = helper("h2", { state: "failed" as const, text: "No network", endedAt: 900 });
    const stopped = helper("h4", { state: "stopped" as const, endedAt: 900 });
    expect(islandsOf(ended([done, failed]), tr, 1_000)).toMatchObject([{ status: "partial" }]);
    // Failed when no piece ended well, though her turn did.
    expect(islandsOf(ended([failed]), tr, 1_000)).toMatchObject([{ status: "failed" }]);
    expect(islandsOf(ended([stopped, failed]), tr, 1_000)).toMatchObject([{ status: "failed" }]);
    expect(islandsOf(ended([done]), tr, 1_000)).toMatchObject([{ status: "done" }]);
    // Work handed over from what failed, that then ended well, is what the island says.
    const over = helper("h3", {
      batch: "b2",
      state: "done" as const,
      endedAt: 950,
      follows: { task: "h2", how: "hand" as const },
    });
    expect(islandsOf(ended([over, done, failed]), tr, 1_000)).toMatchObject([{ status: "done" }]);
  });

  it("says on its row that she closed a place's window, and counts what she closed (ADR 0802)", () => {
    const s = desk(["notes", "sheet"], { sheet: 1 });
    const closed = [
      { id: "endue.browser", line: 1, title: "Browser", app: "endue.browser", at: 5_000 },
      { id: "reader", line: 1, title: "Price list", at: 6_000 },
      {
        id: "endue.mail",
        line: 1,
        title: "Mail",
        app: "endue.mail",
        at: 7_000,
        quiet: true as const,
      },
    ];
    const working = {
      ...s,
      islands: { ...s.islands, closed, spare: ["sheet"] },
      erisTasks: [task(1, [row("endue.browser", "done"), row("sheet", "working")])],
    };
    const [island] = islandsOf(working, tr, 8_000);
    expect(island?.closed).toEqual(["endue.browser", "reader"]);
    expect(island?.spare).toEqual(["sheet"]);
    expect(island?.rows.map((r) => [r.key, r.windows, r.closed ?? []])).toEqual([
      ["app:endue.browser", [], ["endue.browser"]],
      ["app:sheet", ["sheet"], []],
      ["closed:reader", [], ["reader"]],
    ]);
  });

  it("lists only what the work left once it ended: its results, the answers it was handed and what failed (ADR 0802)", () => {
    const s = desk(["notes", "sheet"], { sheet: 1 });
    const ended = {
      ...s,
      islands: {
        ...s.islands,
        closed: [
          { id: "endue.browser", line: 1, title: "Browser", app: "endue.browser", at: 5_000 },
        ],
      },
      helpers: [helper("h1", { state: "done" as const })],
      erisTasks: [
        task(
          1,
          [
            row("endue.browser", "done"),
            row("sheet", "done", { made: true }),
            row("endue.mail", "failed", { message: "No network" }),
          ],
          { state: "done" as const, endedAt: 9_000, batches: ["b1"] },
        ),
      ],
    };
    const [island] = islandsOf(ended, tr, 10_000);
    expect(island?.group).toBe("ended");
    // The agent's answer stays, with the button that opens it.
    expect(island?.rows.map((r) => r.key)).toEqual(["app:sheet", "app:endue.mail", "handed:h1"]);
    expect(island?.rows[2]).toMatchObject({ state: "done", view: "local:claude" });
    expect(island?.closed).toEqual(["endue.browser"]);
  });

  it("keeps an ended island past its minute for the map, until the person puts it away", () => {
    const s = {
      ...desk(["notes"]),
      erisTasks: [task(1, [], { state: "done" as const, endedAt: 500, batches: ["b1"] })],
      helpers: [helper("h1", { state: "done" as const, endedAt: 900 })],
    };
    const later = 900 + LINGER_MS * 10;
    expect(islandsOf(s, tr, later)).toEqual([]);
    expect(islandsOf(s, tr, later, (id) => id, { keep: true })).toMatchObject([
      { line: 1, group: "ended", status: "done" },
    ]);
    const gone = { ...s, islands: { ...s.islands, gone: [1] } };
    expect(islandsOf(gone, tr, later, (id) => id, { keep: true })).toEqual([]);
  });

  it("shows no island the person put away, and only the windows of the desktop in front", () => {
    const s = {
      ...desk(["notes", "browser"], { browser: 1, elsewhere: 1 }),
      erisTasks: [task(1, [row("browser", "working")])],
    };
    expect(islandsOf(s, tr, 2_000)[0]?.windows).toEqual(["browser"]);
    const gone = { ...s, islands: { ...s.islands, gone: [1] } };
    expect(islandsOf(gone, tr, 2_000)).toEqual([]);
  });
});

// What a place's row says once it answered, or failed, in the person's words (FT-06, ADR 0760).
describe("an island's row says what its place answered", () => {
  it("what a done call found, and why a failed one failed, its app named once", () => {
    const failed = row("endue.local-agents", "failed", {
      name: "Local agents",
      title: "Local agents: list the agents",
      message: "endue.local-agents is asleep and its frame cannot load",
    });
    const s = {
      ...desk(["browser"], { browser: 1 }),
      erisTasks: [
        task(1, [
          row("browser", "done", { title: "Open the pricing page", gist: "3 plans, from $8" }),
          failed,
        ]),
      ],
    };
    const [island] = islandsOf(s, tr, 2_000);
    const said = Object.fromEntries((island?.rows ?? []).map((r) => [r.key, r.what]));
    expect(said["app:browser"]).toBe("3 plans, from $8");
    expect(said["app:endue.local-agents"]).toBe(
      "List the agents failed: the app stopped, so it could not answer. Reload it and ask again",
    );
  });
});

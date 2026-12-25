import type { Item } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { assetUrl, entriesFromItems, fillArgs, UniversalError } from "./index";
import { loadUniversal, type UniversalHost } from "./universal-load";

describe("the helpers", () => {
  it("fill action args from the entry: one placeholder keeps its type, braces escape", () => {
    const scope = { id: "t1", estimate: 3, raw: { owner: "Mina" }, move: { to: "done" } };
    expect(
      fillArgs(
        { id: "{id}", n: "{estimate}", to: "{move.to}", text: "{raw.owner} {{x}}", list: ["{id}"] },
        scope,
      ),
    ).toEqual({ id: "t1", n: 3, to: "done", text: "Mina {x}", list: ["t1"] });
    expect(fillArgs("{missing}", scope)).toBe("");
  });

  it("find assets under the app's folder on the desk's scheme, else next to the frame", () => {
    expect(
      assetUrl(
        "example.board",
        "data/b.yaml",
        "desk-app-surface://localhost/example.board/ui/index.html",
      ),
    ).toBe("desk-app-surface://localhost/example.board/data/b.yaml");
    expect(assetUrl("example.board", "b.yaml", "http://127.0.0.1:5173/apps/x/index.html")).toBe(
      "http://127.0.0.1:5173/apps/x/b.yaml",
    );
    // On the surface's own host (#36), in both forms of the scheme, the asset stays on it.
    for (const origin of [
      "desk-app-surface://main.example-board",
      "http://desk-app-surface.main.example-board.localhost",
    ]) {
      expect(
        assetUrl("example.board", "data/b.yaml", `${origin}/example.board/ui/index.html`),
      ).toBe(`${origin}/example.board/data/b.yaml`);
    }
  });

  it("read an asset only from the app's own folder, in the shape the view spec gives it", async () => {
    const base = "desk-app-surface://main.example-board/example.board/ui/index.html";
    const at = (asset: string) => assetUrl("example.board", asset, base);
    const root = "desk-app-surface://main.example-board/example.board";
    expect(at("b.yaml")).toBe(`${root}/b.yaml`);
    expect(at("data/week/b.yaml")).toBe(`${root}/data/week/b.yaml`);
    expect(at("data/b.yaml?v=2")).toBe(`${root}/data/b.yaml?v=2`);
    expect(at("data/a%20b.yaml")).toBe(`${root}/data/a%20b.yaml`);
    // A parent, plain or percent-encoded in any case and at any depth, a path from the root or
    // the home folder, another host, a scheme or a backslash: none of them is an asset of the app.
    for (const asset of [
      "../other.app/b.yaml",
      "data/../../other.app/b.yaml",
      "%2e%2e/other.app/b.yaml",
      "%2E%2E/other.app/b.yaml",
      "data/%2e%2e/%2E%2e/other.app/b.yaml",
      ".%2e/other.app/b.yaml",
      "data/..%2fother.app",
      "%2fother.app/b.yaml",
      "/other.app/b.yaml",
      "//localhost/other.app/b.yaml",
      "~/notes/b.yaml",
      "http://desk-app-surface.localhost/other.app/b.yaml",
      "desk-app-surface://localhost/other.app/b.yaml",
      "data\\b.yaml",
      "",
    ])
      expect(() => at(asset), asset).toThrow(UniversalError);
    // Next to a frame that is not on the desk's scheme, the same: no climbing out of its folder.
    expect(() =>
      assetUrl("example.board", "%2e%2e/b.yaml", "http://127.0.0.1:5173/apps/x/index.html"),
    ).toThrow(UniversalError);
    // The loader fetches nothing for such an asset.
    const fetch = vi.fn(async () => ({ ok: true, status: 200, text: async () => "entries: []" }));
    const host = {
      appId: "example.board",
      base,
      fetch,
      call: vi.fn(),
      run: vi.fn(),
      query: vi.fn(),
    } as unknown as UniversalHost;
    await expect(loadUniversal(host, { asset: "%2e%2e/other.app/b.yaml" })).rejects.toThrow(
      UniversalError,
    );
    expect(fetch).not.toHaveBeenCalled();
    await expect(loadUniversal(host, { asset: "data/b.yaml" })).resolves.toEqual({ entries: [] });
    expect(fetch).toHaveBeenCalledWith(`${root}/data/b.yaml`);
  });

  it("give an all-day event its date and a message its sender", () => {
    const source = { connector: "c", instance: "i" };
    const items: Item[] = [
      {
        kind: "event",
        id: "e",
        source,
        title: "Holiday",
        updatedAt: "2026-11-01T00:00:00Z",
        start: "2026-11-04T00:00:00+09:00",
        end: "2026-11-05T00:00:00+09:00",
        allDay: true,
      },
      {
        kind: "message",
        id: "m",
        source,
        title: "Hi",
        updatedAt: "2026-11-01T00:00:00Z",
        from: { name: "Mina" },
        receivedAt: "2026-11-01T09:00:00Z",
        unread: true,
        snippet: "Lunch?",
      },
    ];
    const [event, message] = entriesFromItems(items);
    expect(event).toMatchObject({ start: "2026-11-04", end: "2026-11-05T00:00:00+09:00" });
    expect(message).toMatchObject({
      author: "Mina",
      start: "2026-11-01T09:00:00Z",
      status: "unread",
      text: "Lunch?",
    });
  });

  it("give a run its state as its column, its agent as its author and its approval (ADR 0100)", () => {
    const source = { connector: "desk.agents", instance: "default" };
    const items: Item[] = [
      {
        kind: "run",
        id: "run-4",
        source,
        title: "Local agents: hand an agent a task",
        updatedAt: "2026-11-05T09:31:00Z",
        agent: "eris",
        state: "waiting",
        startedAt: "2026-11-05T09:31:00Z",
        command: "endue.local-agents.work",
        approval: "a-7",
      },
      {
        kind: "run",
        id: "run-3",
        source,
        title: "Latest mail",
        updatedAt: "2026-11-05T09:30:05Z",
        agent: "eris",
        state: "done",
        startedAt: "2026-11-05T09:30:01Z",
        endedAt: "2026-11-05T09:30:05Z",
        result: "2 new messages",
      },
    ];
    const [waiting, done] = entriesFromItems(items);
    expect(waiting).toMatchObject({
      group: "waiting",
      status: "waiting",
      author: "eris",
      start: "2026-11-05T09:31:00Z",
      approval: "a-7",
      tags: ["endue.local-agents.work"],
    });
    expect(done).toMatchObject({
      group: "done",
      end: "2026-11-05T09:30:05Z",
      detail: "2 new messages",
    });
    expect(done).not.toHaveProperty("approval");
  });
});

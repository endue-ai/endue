import type { Item } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { assetUrl, entriesFromItems, fillArgs } from "./index";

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

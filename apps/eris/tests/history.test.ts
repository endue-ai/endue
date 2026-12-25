// @vitest-environment jsdom
// The Eris app reads the core's store instead of a history of its own (#1156, ADR 0575): its Now
// tab shows the current conversation as the core keeps it, after a reload too, and it keeps neither
// messages in its frame's state nor exchanges for the palette, which finds conversations through
// the core's index (ADR 0506).
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { clearOwnSearch } from "../ui/store.js";
import { mounted } from "./conversation-harness";

const CURRENT = {
  conversations: [
    {
      id: "c-busan",
      title: "plan the trip to Busan",
      updatedAt: "2026-12-01T10:00:00Z",
      lines: [
        { kind: "person" as const, text: "plan the trip to Busan" },
        { kind: "eris" as const, text: "The KTX leaves Seoul at nine." },
      ],
    },
    { id: "c-old", title: "an older one", updatedAt: "2026-11-01T10:00:00Z" },
  ],
  current: "c-busan",
};
const framed = {
  pose: "idle",
  conversation: { version: 1, messages: [{ role: "user", text: "kept in the frame" }] },
};

describe("the Now tab", () => {
  it("reads the current conversation from the core", async () => {
    const h = mounted({ saved: framed, core: CURRENT });
    await h.app.recall();
    expect(h.text()).not.toContain("kept in the frame");
    const said = [...h.doc.querySelectorAll("#conversation article")].map((a) => [
      (a as HTMLElement).dataset.role,
      a.querySelector("p")?.textContent,
    ]);
    expect(said).toEqual([
      ["user", "plan the trip to Busan"],
      ["assistant", "The KTX leaves Seoul at nine."],
    ]);
    expect(h.calls.map((c) => c.method)).toEqual([
      "brain.conversations.list",
      "brain.conversations.get",
    ]);
    expect(h.calls[1]?.params).toMatchObject({ conversationId: "c-busan" });

    // A turn of its own still streams in, and nothing of it is kept in the frame's state.
    await h.send("and the way back");
    h.emit("started");
    h.emit("delta", "The last train is at ten.");
    h.emit("completed");
    expect(h.text()).toContain("The last train is at ten.");
    expect((h.saved() as { conversation?: unknown }).conversation).toBeUndefined();
  });

  it("shows nothing of its own when the core keeps no current conversation", async () => {
    const h = mounted({ saved: framed, core: { conversations: [] } });
    await h.app.recall();
    expect(h.doc.querySelectorAll("#conversation article")).toHaveLength(0);
    expect(h.calls.some((c) => c.method === "brain.say")).toBe(false);
  });
});

describe("the palette", () => {
  it("keeps no palette history of its own", async () => {
    const app = JSON.parse(readFileSync("apps/eris/app.json", "utf8"));
    const ids = app.contributes.commands.map((c: { id: string }) => c.id);
    expect(ids).toContain("endue.eris.conversations");
    expect(ids).not.toContain("endue.eris.search-open");
    expect(existsSync("apps/eris/ui/search.js")).toBe(false);

    const calls: Array<[string, unknown]> = [];
    await clearOwnSearch({
      call: async (method: string, params: unknown) => {
        calls.push([method, params]);
        return {};
      },
    });
    expect(calls).toEqual([["search.replace", { documents: [] }]]);
  });
});

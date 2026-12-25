// @vitest-environment jsdom
// Eris's conversations window (#1156, ADR 0575): the Conversations tab of the Eris app lists what
// the core keeps (ADR 0506), searches it, opens one, goes on in it, starts a new one, deletes and
// exports one. It has no field to talk to Eris in: she is spoken to by voice, the hold shortcut or
// the talk line, and a conversation picked here is where her next line goes.
import { describe, expect, it } from "vitest";
import { say } from "./english";
import { type Kept, mountWindow } from "./store-harness";

const BUSAN: Kept = {
  id: "c-busan",
  title: "plan the trip to Busan",
  updatedAt: "2026-12-01T10:00:00Z",
  lines: [
    { kind: "person", text: "plan the trip to Busan" },
    { kind: "step", title: "Opened the calendar", ok: true },
    { kind: "eris", text: "The KTX leaves Seoul at nine." },
  ],
};
const EMPTY: Kept = { id: "c-empty", updatedAt: "2026-12-03T09:00:00Z" };
const TRAIN: Kept = {
  id: "c-train",
  title: "book the KTX",
  updatedAt: "2026-12-02T09:00:00Z",
  lines: [{ kind: "person", text: "book the KTX" }],
};
const all = [BUSAN, EMPTY, TRAIN];

describe("the conversations window", () => {
  it("lists the core's conversations newest first, titled from their first line", async () => {
    const w = mountWindow({ conversations: all, current: "c-train" });
    await w.conversations();
    expect(w.el("#tab-conversations").getAttribute("aria-selected")).toBe("true");
    expect(w.el("#conversations").hidden).toBe(false);
    expect(w.el("#root").hidden).toBe(true);
    expect(w.rows()).toEqual([
      say("conversations.untitled"),
      "book the KTX",
      "plan the trip to Busan",
    ]);
    expect(w.row("c-train").getAttribute("aria-current")).toBe("true");
    expect(w.row("c-busan").hasAttribute("aria-current")).toBe(false);
    expect(w.core.called("brain.conversations.list")[0]).toMatchObject({
      scope: { permission: "brain:converse" },
    });
  });

  it("a list that cannot be read says why, and is read again on a press", async () => {
    const fails: Record<string, string> = { "brain.conversations.list": "timeout" };
    const w = mountWindow({ conversations: all, fails });
    await w.conversations();
    expect(w.rows()).toEqual([]);
    expect(w.el("#found .desk-error-title").textContent).toContain(say("conversations.failed"));
    expect(w.el("#found").textContent).not.toContain(say("conversations.none"));
    delete fails["brain.conversations.list"];
    await w.press("#found .desk-error-actions button");
    expect(w.rows()).toHaveLength(3);
    expect(w.el("#found").textContent).toBe("");
  });

  it("searches the store", async () => {
    const w = mountWindow({ conversations: all });
    await w.conversations();
    await w.search("ktx");
    expect(w.core.called("brain.conversations.list").at(-1)).toMatchObject({ query: "ktx" });
    expect(w.rows()).toEqual(["book the KTX", "plan the trip to Busan"]);
    expect(w.row("c-busan").querySelector(".desk-list-desc")?.textContent).toBe(
      "The KTX leaves Seoul at nine.",
    );
    await w.search("Jeju");
    expect(w.rows()).toEqual([]);
    expect(w.el("#found").textContent).toBe(say("conversations.noMatch", { query: "Jeju" }));
  });

  it("opens one and goes on with it, with no field to type in", async () => {
    const w = mountWindow({ conversations: all, current: "c-train" });
    await w.conversations();
    await w.open("c-busan");
    expect(w.core.called("brain.conversations.get").at(-1)).toMatchObject({
      conversationId: "c-busan",
    });
    expect(w.el("#opened").hidden).toBe(false);
    expect(w.el("#opened-title").textContent).toBe("plan the trip to Busan");
    const lines = [...w.doc.querySelectorAll("#lines article")];
    expect(lines.map((l) => (l as HTMLElement).dataset.kind)).toEqual(["person", "step", "eris"]);
    expect(w.el("#lines").textContent).toContain("The KTX leaves Seoul at nine.");
    expect(w.el("#lines").textContent).toContain("Opened the calendar");

    await w.press("#resume");
    expect(w.core.called("brain.conversations.resume")).toEqual([
      { conversationId: "c-busan", scope: { permission: "brain:converse" } },
    ]);
    expect(w.core.current()).toBe("c-busan");
    expect(w.el("#opened-status").textContent).toBe(say("conversations.resumed"));
    await w.press("#back");
    expect(w.row("c-busan").getAttribute("aria-current")).toBe("true");
    expect(w.row("c-train").hasAttribute("aria-current")).toBe(false);

    // Eris is spoken to elsewhere: the window holds no field but its search.
    const fields = w.el("#conversations").querySelectorAll("input, textarea, [contenteditable]");
    expect([...fields].map((f) => [f.id, (f as HTMLInputElement).type])).toEqual([
      ["find", "search"],
    ]);
  });

  it("starts a new one", async () => {
    const w = mountWindow({ conversations: all, current: "c-train" });
    await w.conversations();
    await w.press("#new");
    expect(w.core.called("brain.conversations.new")).toHaveLength(1);
    expect(w.core.current()).toBe("c-new-1");
    expect(w.el("#found").textContent).toBe(say("conversations.started"));
    expect(w.row("c-new-1").getAttribute("aria-current")).toBe("true");
  });

  it("deletes only after asking", async () => {
    const w = mountWindow({ conversations: all });
    await w.conversations();
    await w.open("c-busan");
    await w.press("#delete");
    expect(w.el("#confirm").hidden).toBe(false);
    expect(w.el("#confirm").textContent).toContain("plan the trip to Busan");
    expect(w.core.called("brain.conversations.delete")).toEqual([]);
    await w.press("#confirm-keep");
    expect(w.el("#confirm").hidden).toBe(true);
    expect(w.core.called("brain.conversations.delete")).toEqual([]);

    await w.press("#delete");
    await w.press("#confirm-delete");
    expect(w.core.called("brain.conversations.delete")).toEqual([
      { conversationId: "c-busan", scope: { permission: "brain:converse" } },
    ]);
    expect(w.el("#opened").hidden).toBe(true);
    expect(w.rows()).toEqual([say("conversations.untitled"), "book the KTX"]);
  });

  it("exports as Markdown or JSON to the file the person picks", async () => {
    const w = mountWindow({ conversations: all, save: "~/Documents/busan.md" });
    await w.conversations();
    await w.open("c-busan");
    await w.press("#export");
    await w.press('#export-menu [data-format="markdown"]');
    expect(w.core.called("brain.conversations.export")).toEqual([
      { conversationId: "c-busan", format: "markdown", scope: { permission: "brain:converse" } },
    ]);
    expect(w.core.called("dialog.save")[0]).toMatchObject({ suggestedName: "c-busan.md" });
    expect(w.core.called("fs.write")).toEqual([
      {
        path: "~/Documents/busan.md",
        content: "# plan the trip to Busan\n",
        encoding: "utf8",
        scope: { permission: "fs:write", paths: ["~/Documents/busan.md"] },
      },
    ]);
    expect(w.el("#opened-status").textContent).toBe(
      say("conversations.exported", { path: "~/Documents/busan.md" }),
    );

    const cancelled = mountWindow({ conversations: all, save: null });
    await cancelled.conversations();
    await cancelled.open("c-busan");
    await cancelled.press("#export");
    await cancelled.press('#export-menu [data-format="json"]');
    expect(cancelled.core.called("dialog.save")[0]).toMatchObject({
      suggestedName: "c-busan.json",
    });
    expect(cancelled.core.called("fs.write")).toEqual([]);
  });
});

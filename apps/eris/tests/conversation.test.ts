// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { mounted } from "./conversation-harness";
import { say } from "./english";

describe("readable Eris conversation", () => {
  it("keeps both exchanges and combines streamed deltas once without moving input focus", async () => {
    const h = mounted();
    h.input.focus();
    await h.send("first question");
    h.emit("started");
    h.emit("delta", "first ");
    h.emit("delta", "answer");
    h.emit("completed");
    await h.send("second question");
    h.emit("started");
    h.emit("delta", "second answer");
    h.emit("completed");
    h.emit("completed");
    expect(h.text()).toContain("first question");
    expect(h.text()).toContain("first answer");
    expect(h.text()).toContain("second question");
    expect(h.text().match(/second answer/g)).toHaveLength(1);
    expect(h.doc.activeElement).toBe(h.input);
  });

  it("shows the last 50 lines of a long conversation the core keeps, without sending them again", async () => {
    const lines = Array.from({ length: 30 }, (_, i) => [
      { kind: "person" as const, text: `question ${i}` },
      { kind: "eris" as const, text: `answer ${i}` },
    ]).flat();
    const h = mounted({
      core: {
        conversations: [
          { id: "c-long", title: "question 0", updatedAt: "2026-12-01T10:00:00Z", lines },
        ],
        current: "c-long",
      },
    });
    await h.app.recall();
    const shown = [...h.doc.querySelectorAll("#conversation article p")].map((p) => p.textContent);
    expect(shown).toHaveLength(50);
    expect(shown[0]).toBe("question 5");
    expect(shown.at(-1)).toBe("answer 29");
    expect(h.calls.some((c) => c.method === "brain.say")).toBe(false);
  });

  it("keeps the question and visible failure when the brain rejects a send", async () => {
    const h = mounted({ failSend: true });
    await h.send("keep my question");
    expect(h.input.value).toBe("keep my question");
    expect(h.text()).toContain("keep my question");
    expect(h.text()).toContain(say("talk.failed"));
  });

  it("after a reload shows what the core kept of an interrupted turn, without asking her again", async () => {
    const h = mounted({
      saved: {
        conversation: { version: 1, messages: [{ role: "user", text: "old", pending: true }] },
      },
      core: {
        conversations: [
          {
            id: "c-1",
            title: "keep this pending question",
            updatedAt: "2026-12-01T10:00:00Z",
            lines: [{ kind: "person", text: "keep this pending question" }],
          },
        ],
        current: "c-1",
      },
    });
    await h.app.recall();
    expect(h.text()).toContain("keep this pending question");
    expect(h.text()).not.toContain("old");
    expect(h.calls.some((c) => c.method === "brain.say")).toBe(false);
  });

  it("a turn streaming on the page stays when the store is read meanwhile", async () => {
    const h = mounted({ core: { conversations: [] } });
    await h.send("still answering");
    h.emit("started");
    h.emit("delta", "half of it ");
    await h.app.recall();
    expect(h.text()).toContain("still answering");
    expect(h.text()).toContain("half of it");
  });

  it("keeps offline progress and renders answer markup only as text", async () => {
    const h = mounted();
    await h.send("hello");
    h.emit("offline", "Waiting for connection");
    expect(h.text()).toContain("Waiting for connection");
    h.emit("online");
    h.emit("started");
    h.emit("delta", '<img src=x onerror="alert(1)">');
    h.emit("completed");
    expect(h.text()).toContain('<img src=x onerror="alert(1)">');
    expect(h.doc.querySelectorAll("#conversation img")).toHaveLength(0);
  });
});

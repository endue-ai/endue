// @vitest-environment jsdom
// Settings › Eris voice › What Eris keeps (ADR 0667, #1320).
import { describe, expect, it, vi } from "vitest";
import { ASKING, ERASE, READ } from "../keeps/mount";
import type { KeepState } from "../keeps/read";
import { KEEPS } from "../keeps/registry";
import { mountKeepsSettings } from "./eris-keeps";

const AT = Date.parse("2026-12-11T10:00:00Z");
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function desk(stores: KeepState[]) {
  let read = stores;
  let asking: { waiting: boolean; code?: number } = { waiting: false };
  const run = vi.fn(async (id: string, args?: unknown) => {
    if (id === READ) return { stores: read };
    if (id === ASKING) return asking;
    if (id === ERASE) {
      const given = args as { store?: string; all?: boolean; answer?: string };
      if (given.all) asking = { waiting: true, code: 47 };
      if (given.answer === "47") asking = { waiting: false };
      return given.answer ? { said: given.answer === "47" ? "네, 할게요." : "다시요." } : {};
    }
    return undefined;
  });
  const commands = { has: (id: string) => id !== "desk.apps.open", run };
  const group = mountKeepsSettings(commands, "ko", { pollMs: 5 });
  document.body.replaceChildren(group.el);
  return {
    group,
    run,
    el: group.el,
    setRead: (next: KeepState[]) => {
      read = next;
    },
    row: (id: string) => group.el.querySelector<HTMLElement>(`[data-keep="${id}"]`),
  };
}

describe("what Eris keeps, in Settings", () => {
  it("lists every store with its size, its words and its last write", async () => {
    const d = desk([
      { id: "facts", count: 12, at: AT },
      { id: "feed", bytes: 2048 },
      { id: "habits", bytes: 0 },
      { id: "phones", failed: true },
    ]);
    await flush();
    expect(d.el.querySelectorAll("[data-keep]")).toHaveLength(KEEPS.length);
    const facts = d.row("facts");
    expect(facts?.textContent).toContain("사실과 취향");
    expect(facts?.textContent).toContain("바로잡아 준 내용");
    const meta = facts?.querySelector('[data-role="meta"]')?.textContent ?? "";
    expect(meta).toContain("사실 12개");
    expect(meta).toContain("마지막 기록");
    expect(d.row("feed")?.querySelector('[data-role="meta"]')?.textContent).toBe("2KB");
    expect(d.row("habits")?.querySelector('[data-role="meta"]')?.textContent).toBe("기록 없음");
    expect(d.row("phones")?.querySelector('[data-role="meta"]')?.textContent).toContain(
      "읽을 수 없어요",
    );
    d.group.dispose();
  });

  it("opens a store's own view where it has one", async () => {
    const d = desk([{ id: "facts", count: 1 }]);
    await flush();
    d.row("facts")?.querySelector<HTMLElement>('[data-role="open"]')?.click();
    expect(d.run).toHaveBeenCalledWith("endue.memory.open", undefined);
    // Without its view on this desk, no Open.
    expect(d.row("shortcuts")?.querySelector('[data-role="open"]')).toBeNull();
    d.group.dispose();
  });

  it("asks once more, erases the store and says what waits for a restart", async () => {
    const d = desk([{ id: "feed", bytes: 40 }]);
    await flush();
    const erase = () => d.row("feed")?.querySelector<HTMLElement>('[data-role="erase"]');
    erase()?.click();
    expect(erase()?.textContent).toBe("정말 지우기");
    expect(d.run).not.toHaveBeenCalledWith(ERASE, expect.anything());
    d.setRead([{ id: "feed", bytes: 0, restart: true }]);
    erase()?.click();
    await flush();
    await flush();
    expect(d.run).toHaveBeenCalledWith(ERASE, { store: "feed" });
    expect(d.row("feed")?.querySelector('[data-role="note"]')?.textContent).toContain("다시 시작");
    d.group.dispose();
  });

  it("erases everything with the number Eris shows, typed here", async () => {
    const d = desk([]);
    await flush();
    const all = d.el.querySelector<HTMLElement>('[data-key="setting-eris-keeps"]');
    all?.click();
    await vi.waitFor(() => {
      expect(d.el.querySelector('[data-role="code"]')?.textContent).toContain("47");
    });
    expect(d.run).toHaveBeenCalledWith(ERASE, { all: true });
    const asking = d.el.querySelector<HTMLElement>('[data-role="asking"]');
    expect(asking?.hidden).toBe(false);
    const field = d.el.querySelector<HTMLInputElement>('[data-role="answer"]');
    if (!field) throw new Error("no field");
    field.value = "47";
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(d.run).toHaveBeenCalledWith(ERASE, { answer: "47" });
    await vi.waitFor(() => expect(asking?.hidden).toBe(true));
    d.group.dispose();
  });
});

// @vitest-environment jsdom
// Acceptance tests of #1315 (JV-18): Settings › Eris voice lists her promises and cancels them.
import { describe, expect, it, vi } from "vitest";
import { mountPromiseSettings, PROMISE_CANCEL, PROMISE_LIST } from "./eris-promises";

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("Settings › Eris voice › Promises and timers", () => {
  it("lists promises and timers with when they are due, and Cancel removes one", async () => {
    let promises = [
      { id: "p1", label: "5분 타이머", when: "오후 2:05" },
      { id: "p2", label: "‘전화하라고’ 알림", when: "오후 3:00" },
      { id: "p3", label: "회의 끝나면", when: "회의 끝나면" },
    ];
    const looks: (() => void)[] = [];
    const run = vi.fn(async (id: string, args?: unknown) => {
      if (id === PROMISE_LIST) return { promises };
      if (id === PROMISE_CANCEL) {
        const gone = (args as { id: string }).id;
        promises = promises.filter((p) => p.id !== gone);
      }
      return {};
    });
    const group = mountPromiseSettings({ has: () => true, run }, "ko", {
      every: (_ms, look) => {
        looks.push(look);
        return () => {};
      },
    });
    await settle();
    const rows = () => [...group.el.querySelectorAll<HTMLElement>("[data-promise]")];
    expect(group.el.querySelector("h3")?.textContent).toBe("약속과 타이머");
    expect(rows().map((r) => r.querySelector("span")?.textContent)).toEqual([
      "5분 타이머",
      "‘전화하라고’ 알림",
      "회의 끝나면",
    ]);
    expect(rows().map((r) => r.querySelector("p")?.textContent)).toEqual([
      "오후 2:05",
      "오후 3:00",
      "회의 끝나면",
    ]);
    rows()[1]?.querySelector("button")?.click();
    await settle();
    await settle();
    expect(run).toHaveBeenCalledWith(PROMISE_CANCEL, { id: "p2" });
    expect(rows().map((r) => r.dataset.promise)).toEqual(["p1", "p3"]);
    // One she makes elsewhere shows at the next look; none left says so.
    promises = [];
    for (const look of looks) look();
    await settle();
    expect(rows()).toEqual([]);
    expect(group.el.querySelector('[data-key="eris-promises-none"]')?.textContent).toContain(
      "기다리는 약속이 없어요",
    );
    group.dispose();
  });

  it("a desk without the commands shows that nothing waits", async () => {
    const group = mountPromiseSettings({ has: () => false, run: vi.fn() }, "en", {
      every: () => () => {},
    });
    await settle();
    expect(group.el.textContent).toContain("Nothing is waiting");
  });
});

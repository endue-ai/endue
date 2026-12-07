import { describe, expect, it, vi } from "vitest";
import { emptyState, Store, sampleState } from "./state";

describe("the shell's state", () => {
  it("starts empty in the app: no sample drawer items, attention, desks, brain or listening", () => {
    const s = emptyState("en");
    expect(s.drawer).toEqual([]);
    expect(s.attention).toEqual([]);
    expect(s.desks).toEqual([]);
    expect(s.brain).toEqual({ mode: "offline" });
    expect(s.sees).toEqual({ folders: [], calendar: false, mail: false, mic: false });
    expect(s.listening).toBe(false);
    expect(s.lang).toBe("en");
  });

  it("keeps the sample state for the dev page and the fixtures, dated from a wall clock", () => {
    const epoch = Date.parse("2026-10-28T09:00:00.000Z");
    const s = sampleState("ko", epoch);
    expect(s.drawer.map((d) => d.name)).toEqual([
      "brief.pdf",
      "Weather this week",
      "Inbox summary",
    ]);
    expect(s.drawer.map((d) => (epoch - d.at) / 3_600_000)).toEqual([3, 2, 18]);
    expect(s.attention).toHaveLength(2);
  });
});

describe("watching the shell's state", () => {
  it("hears what changed by value, once for each change", () => {
    const store = new Store(emptyState("en"));
    const heard = vi.fn();
    const off = store.watch((s) => [s.pan, s.focused, s.edges.filter((e) => e !== "top")], heard);
    store.set({ lang: "ko" });
    store.set({ pan: {}, edges: ["top"] });
    expect(heard, "new objects, the same value").not.toHaveBeenCalled();
    store.set({ focused: "endue.notes" });
    expect(heard).toHaveBeenLastCalledWith([{}, "endue.notes", []]);
    store.set({ edges: ["left", "top"] });
    store.set({ edges: ["left"] });
    expect(heard).toHaveBeenCalledTimes(2);
    store.set({ focused: null, edges: [] });
    expect(heard).toHaveBeenCalledTimes(3);
    off();
    store.set({ focused: "endue.mail" });
    expect(heard).toHaveBeenCalledTimes(3);
  });

  it("hears an array grow, shrink and go", () => {
    const store = new Store(emptyState("en"));
    const heard = vi.fn();
    store.watch((s) => (s.popover ? s.edges : null), heard);
    store.set({ popover: "tasks", edges: ["left"] });
    store.set({ edges: ["left", "top"] });
    store.set({ edges: [] });
    store.set({ popover: null });
    expect(heard.mock.calls).toEqual([[["left"]], [["left", "top"]], [[]], [null]]);
  });

  it("writes out no part that stayed the same object", () => {
    const toJSON = vi.fn(() => "a face of half a megabyte");
    const pictures = { mira: { toJSON } as unknown as string };
    const state = emptyState("en");
    const store = new Store({ ...state, endue: { ...state.endue, pictures } });
    const heard = vi.fn();
    store.watch((s) => [s.endue.pictures, s.localRuns.map((r) => r.agent), s.focused], heard);
    expect(toJSON).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 100; i++) store.set({ composer: { open: true, text: "x", selected: i } });
    for (let i = 0; i < 100; i++) store.set({ focused: `window-${i}` });
    expect(heard).toHaveBeenCalledTimes(100);
    expect(toJSON).toHaveBeenCalledTimes(1);
  });
});

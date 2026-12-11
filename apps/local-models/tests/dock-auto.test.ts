// dock-auto: off, the dock opens only by its command; on, it opens on the first load and closes a
// minute of the injected clock after the last unload, unless a model loads within that minute.
import { describe, expect, it } from "vitest";
import { AUTO_CLOSE_MS, createDockAuto } from "../ui/dock/window.js";
import { fakeClock } from "./live-harness.js";

function autoWith(on: boolean) {
  const clock = fakeClock();
  const seen: string[] = [];
  let open = false;
  const dock = {
    show: async () => {
      seen.push("show");
      open = true;
    },
    hide: async () => {
      seen.push("hide");
      open = false;
    },
  };
  let setting = on;
  const auto = createDockAuto({ on: () => setting, dock, clock });
  return { auto, clock, seen, isOpen: () => open, set: (v: boolean) => (setting = v) };
}

describe("dock-auto", () => {
  it("with dock-auto off the dock opens only by its command", () => {
    const { auto, clock, seen } = autoWith(false);
    auto.loaded(1);
    auto.loaded(2);
    auto.loaded(0);
    clock.advance(AUTO_CLOSE_MS * 2);
    auto.loaded(1);
    expect(seen).toEqual([]);
  });

  it("with dock-auto on the dock opens on the first load and closes a minute after the last unload", () => {
    const { auto, clock, seen, isOpen } = autoWith(true);
    auto.loaded(1);
    expect(seen).toEqual(["show"]);
    auto.loaded(2);
    expect(seen).toEqual(["show"]);
    auto.loaded(0);
    clock.advance(AUTO_CLOSE_MS - 1);
    expect(isOpen()).toBe(true);
    // A load within the minute keeps it open.
    auto.loaded(1);
    clock.advance(AUTO_CLOSE_MS * 2);
    expect(seen).toEqual(["show"]);
    expect(isOpen()).toBe(true);
    auto.loaded(0);
    clock.advance(AUTO_CLOSE_MS);
    expect(seen).toEqual(["show", "hide"]);
    expect(isOpen()).toBe(false);
  });
});

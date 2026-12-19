// @vitest-environment jsdom
// The chips on Eris's threads (ADR 0760): one that would reach over a window hides, and stays hidden
// for as long as it would. A hidden chip lays out as nothing (display: none), so measured hidden it
// fit anywhere, showed again the next frame and hid the one after: it blinked every frame.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ManualClock } from "../clock";
import { Ticker } from "../shell/ticker";
import { type ChipWay, mountChips, RIDE_MS } from "./thread-chips";
import type { PlacedThread } from "./threads";

const thread = (more: Partial<PlacedThread> = {}): PlacedThread => ({
  id: "1:app:endue.mail",
  task: 1,
  place: "app:endue.mail",
  kind: "app",
  name: "Mail",
  provider: "endue.mail",
  colour: "gold",
  phase: "faded",
  since: 0,
  level: 0.4,
  calls: 1,
  lead: true,
  windows: ["w1"],
  gist: "3 new messages",
  ...more,
});

/** A straight way from her at (100, 400) to a window's end at (600, 400). */
const way = (more: Partial<PlacedThread> = {}): ChipWay => ({
  thread: thread(more),
  from: { x: 100, y: 400 },
  to: { x: 600, y: 400 },
  bend: 0,
});

describe("a thread's chip", () => {
  let layer: HTMLElement;

  beforeEach(() => {
    layer = document.createElement("div");
    document.body.append(layer);
    // As a browser lays it out: 8 px a letter and 18 px high while it shows, nothing while hidden.
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.hidden ? 0 : (this.textContent?.length ?? 0) * 8;
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.hidden ? 0 : 18;
    });
  });

  afterEach(() => {
    layer.remove();
    vi.restoreAllMocks();
  });

  it("that reaches over a window stays hidden frame after frame, and shows once it no longer does", () => {
    const chips = mountChips(layer, { ticker: new Ticker(new ManualClock()) });
    const chip = () => layer.querySelector<HTMLElement>(".eris-thread-chip");
    // It stands at 0.8 of the way, centred above (500, 400): 112 px wide, x 444 to 556. The window
    // reaches x 460, over the chip's left end but not its middle.
    const window = { x: 300, y: 300, w: 160, h: 80 };
    chips.place([way()], [window], 0, false, true);
    expect(chip()?.hidden, "out at the window's end, clear of it").toBe(false);
    const seen: boolean[] = [];
    for (let frame = 0; frame < 4; frame++) {
      chips.place([way()], [window], RIDE_MS + frame * 16, false, true);
      seen.push(chip()?.hidden === true);
    }
    expect(seen, "hidden every frame it stands over the window").toEqual([true, true, true, true]);
    // The window goes: it shows.
    chips.place([way()], [], RIDE_MS + 80, false, true);
    expect(chip()?.hidden).toBe(false);
    chips.dispose();
  });

  it("measures a new line that came while it was hidden, and shows it where it fits", () => {
    const chips = mountChips(layer, { ticker: new Ticker(new ManualClock()) });
    const chip = () => layer.querySelector<HTMLElement>(".eris-thread-chip");
    // One window under where it stands, and a narrow one beside the way's end, under the long line
    // as it comes out (x 544 to 656) but clear of a short one (x 592 to 608).
    const windows = [
      { x: 300, y: 300, w: 160, h: 80 },
      { x: 570, y: 300, w: 20, h: 80 },
    ];
    chips.place([way()], windows, 0, false, true);
    chips.place([way()], windows, RIDE_MS, false, true);
    expect(chip()?.hidden).toBe(true);
    // A short line comes while it is hidden: measured for itself, it comes out clear of both.
    chips.place([way({ gist: "ok" })], windows, RIDE_MS + 16, false, true);
    expect(chip()?.textContent).toBe("ok");
    expect(chip()?.hidden, "out at the way's end").toBe(false);
    // And stands clear of them, x 492 to 508.
    chips.place([way({ gist: "ok" })], windows, 2 * RIDE_MS + 16, false, true);
    expect(chip()?.hidden, "where it stands").toBe(false);
    chips.dispose();
  });
});

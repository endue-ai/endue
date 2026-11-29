import { describe, expect, it } from "vitest";
import { type Line, type Shake, shakes } from "./motion";
import { beat, displayClock, presses, shownAt } from "./motion-beat";

const line = (t: number, e: string, f: unknown = {}): Line => ({ t, e, f });

/** A display that refreshes every `every` milliseconds from 0 to `until`, but for those `untold`. */
function display(every: number, until: number, untold: number[] = []): Line[] {
  const all = Array.from({ length: Math.floor(until / every) + 1 }, (_, k) => k);
  return all
    .filter((k) => !untold.includes(k))
    .map((k) => line(k * every + 1, "refresh", { at: k * every, next: (k + 1) * every }));
}

/** A five-second swing, and what `frames` puts in it. */
function swung(frames: Line[]): { lines: Line[]; shake: Shake } {
  const lines = [
    line(10, "shake", { phase: "press", tag: "beat" }),
    line(1000, "shake", { phase: "swing", on: true }),
    ...frames,
    line(6000, "shake", { phase: "swing", on: false }),
    line(6100, "shake", { phase: "release" }),
    line(6200, "shake", { phase: "done" }),
  ].sort((a, b) => a.t - b.t);
  return { lines, shake: shakes(lines)[0] as Shake };
}

/** Frame `n`, laid out on `slot` and presented 2 ms on, the display showing it at `at`. */
const frame = (n: number, slot: number, at: number | null): Line[] => [
  line(slot + 2, "frame", { n, shown: true, slot, tickMs: 1.5 }),
  line(slot + 40, "shown", { n, at }),
];

/** A frame of the desk's, 60 a second. */
const every = 1000 / 60;
/** When frame `k` of the swing is laid out, on a refresh of the display's, and shown: two later. */
const slotOf = (k: number) => (60 + k) * every;
const shownOf = (k: number) => (62 + k) * every;

/** The swing's 300 frames, but those `changed` says another thing of. */
const steady = (changed: (k: number) => Line[] | undefined = () => undefined) =>
  Array.from({ length: 300 }, (_, k) => k).flatMap(
    (k) => changed(k) ?? frame(k, slotOf(k), shownOf(k)),
  );

describe("the display's clock", () => {
  it("counts the refreshes, and puts in those the display link told nothing of", () => {
    const clock = displayClock(display(16.668, 5000, [40, 41, 90]), 0, 5000, 60);
    expect(clock?.every).toBeCloseTo(16.668, 6);
    expect(clock?.refreshes).toHaveLength(Math.floor(5000 / 16.668) + 1);
    expect(clock?.refreshes[41]).toBeCloseTo(41 * 16.668, 6);
  });

  it("is the display's own, where the display link tells every second refresh alone", () => {
    const odd = Array.from({ length: 300 }, (_, k) => 2 * k + 1);
    const clock = displayClock(display(16.668, 5000, odd), 0, 5000, 60);
    expect(clock?.every).toBeCloseTo(16.668, 6);
    expect(clock?.refreshes[41]).toBeCloseTo(41 * 16.668, 6);
  });

  it("is the display's own, where it refreshes more often than the desk draws", () => {
    const clock = displayClock(display(8.334, 5000), 0, 5000, 60);
    expect(clock?.every).toBeCloseTo(8.334, 6);
  });

  it("is none with nothing to count on", () => {
    expect(displayClock([], 0, 5000, 60)).toBeUndefined();
    expect(displayClock(display(16, 5000), 4900, 5000, 60)).toBeUndefined();
  });
});

describe("a long swing on the display", () => {
  it("shows a frame at each refresh while the beats agree", () => {
    const { lines, shake } = swung([...display(every, 7000), ...steady()]);
    const b = beat(lines, shake, 60);
    expect(b).toMatchObject({ seconds: 3, empty: 0, doubled: 0, unseen: 0, restarts: 0 });
    expect(b?.refreshes).toBe(b?.frames);
    expect(b?.driftMsPerMinute).toBeCloseTo(0, 2);
    // Begun half a millisecond after its slot, and shown two refreshes after that.
    expect(b?.toDisplay).toEqual({ p50: 32.83, p95: 32.83, max: 32.83 });
  });

  it("counts a refresh with no new frame, one two frames came to, and a frame never shown", () => {
    const frames = steady((k) => {
      if (k === 100) return frame(k, slotOf(k), shownOf(k + 1)); // a refresh late
      if (k === 150) return frame(k, slotOf(k), null);
      return undefined;
    });
    const { lines, shake } = swung([...display(every, 7000), ...frames]);
    const b = beat(lines, shake, 60);
    expect(b).toMatchObject({ empty: 2, doubled: 1, unseen: 1 });
  });

  it("says how far the desk's beat gets from the display's, and how often it starts again", () => {
    // A display 0.01 ms slower a refresh than the desk's frames: 3598 of them in a minute.
    const slower = every + 0.01;
    const frames = steady((k) => (k > 120 ? frame(k, slotOf(k) + 5, shownOf(k) + 5) : undefined));
    const { lines, shake } = swung([...display(slower, 7000), ...frames]);
    const b = beat(lines, shake, 60);
    expect(b?.refreshMs).toBeCloseTo(slower, 4);
    expect(b?.driftMsPerMinute).toBeCloseTo(-35.98, 1);
    expect(b?.restarts).toBe(1);
  });

  it("takes the beat as it ran, not as the display's rate has it", () => {
    // A frame rounded to a whole microsecond: 16.667 ms at 60 a second.
    const slot = (k: number) => 1000 + k * 16.667;
    const frames = Array.from({ length: 300 }, (_, k) => k).flatMap((k) =>
      frame(k, slot(k), shownOf(k)),
    );
    const { lines, shake } = swung([...display(every, 7000), ...frames]);
    const b = beat(lines, shake, 60);
    expect(b?.frameMs).toBe(16.667);
    expect(b?.driftMsPerMinute).toBeCloseTo(1.2, 2);
    expect(b?.restarts).toBe(0);
  });

  it("leaves out the swing's first and last second, where it starts and ends", () => {
    const frames = steady((k) => (k < 50 || k > 250 ? frame(k, slotOf(k), null) : undefined));
    const { lines, shake } = swung([...display(every, 7000), ...frames]);
    expect(beat(lines, shake, 60)).toMatchObject({ empty: 0, unseen: 0 });
  });

  it("has nothing to say off screen, or without a display link", () => {
    const { lines, shake } = swung(steady());
    expect(beat(lines, shake, 60)).toBeUndefined();
    const off = steady().map((l) => (l.e === "frame" ? { ...l, f: { ...l.f, shown: false } } : l));
    const unseen = swung([...display(every, 7000), ...off]);
    expect(beat(unseen.lines, unseen.shake, 60)).toBeUndefined();
  });
});

describe("a press's time to the display", () => {
  const press = (t: number) => line(t, "button", { pressed: true });
  const release = (t: number) => line(t, "button", { pressed: false });

  it("is until the display shows the first frame that began after it", () => {
    const lines = [
      ...frame(1, 95, 130), // begun before the press
      press(100),
      release(160),
      ...frame(2, 110, 150),
      ...frame(3, 126, 167),
      press(700),
      release(760),
      ...frame(4, 705, 745),
    ].sort((a, b) => a.t - b.t);
    expect(presses(lines, 0, 1000)).toEqual({ tries: 2, seen: 2, p50: 45, p95: 50, max: 50 });
  });

  it("is counted as a try and no more where nothing was drawn or shown for it", () => {
    const lines = [press(100), ...frame(1, 110, null), press(700), press(1300)];
    lines.push(...frame(2, 1310, 1350));
    const all = lines.sort((a, b) => a.t - b.t);
    expect(presses(all, 0, 2000)).toMatchObject({ tries: 3, seen: 1, max: 50 });
    expect(presses(all, 0, 1000)).toBeUndefined();
  });
});

describe("the frames shown", () => {
  it("are by their numbers, one never shown among them", () => {
    const lines = [...frame(7, 0, 33), ...frame(8, 16, null)];
    expect(shownAt(lines)).toEqual(
      new Map([
        [7, 33],
        [8, null],
      ]),
    );
  });
});

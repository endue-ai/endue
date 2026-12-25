// @vitest-environment jsdom
// The readings on screen: each one's source and time on hover and focus, the sentence of one that is
// missing, the sparkline's colours, and numbers that ease only with full motion.
import "./english";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { OPENAI_MODEL } from "../dev/fake-llm.mjs";
import { createMotion } from "../ui/live/motion.js";
import { createPanels } from "../ui/live/panel.js";
import type { Sample } from "../ui/live/reading.js";
import { catalog, type Mounted, mountLive, words } from "./live-harness.js";

const GIB = 1024 ** 2; // in ps' KiB
const root = document.documentElement;
const server = () => ({ pid: 5150, uid: 501, rss: 2 * GIB, listens: "127.0.0.1:8080" });

let mounted: Mounted | undefined;
/** The frames asked for and not yet drawn. */
let frames: (() => void)[] = [];
beforeEach(() => {
  frames = [];
  root.dataset.motion = "full";
  root.style.setProperty("--desk-motion-base", "220ms");
});
afterEach(async () => {
  document.body.replaceChildren();
  await mounted?.close();
});

async function panelsOf(mount: Mounted) {
  const motion = createMotion({
    clock: mount.clock,
    root,
    frame: (draw: () => void) => frames.push(draw),
  });
  return createPanels({ live: mount.live, messages: await words(), motion });
}

describe("the readings on screen", () => {
  it("every reading names its source on hover and focus", async () => {
    mounted = await mountLive({ machine: { processes: [server()] } });
    await mounted.begin();
    await mounted.pass(3000);
    const { live } = mounted;
    const panels = await panelsOf(mounted);
    const en = catalog("en");
    const tooltip = () => document.querySelector<HTMLElement>("[role='tooltip']:not([hidden])");
    const models = live.latest()?.models ?? [];
    expect(models).toHaveLength(2);

    let shown = 0;
    let absent = 0;
    for (const { key, readings } of models) {
      const panel = panels.of("card", key);
      document.body.append(panel);
      // The same place and model is the same panel: a redraw puts it back as it was.
      expect(panels.of("card", key)).toBe(panel);
      const rows = [...panel.querySelectorAll<HTMLElement>("[data-reading]")];
      expect(rows.map((row) => row.dataset.reading).sort()).toEqual(Object.keys(readings).sort());

      for (const row of rows) {
        const name = row.dataset.reading ?? "";
        const reading = readings[name];
        if (!reading) throw new Error(`no reading ${name}`);
        expect(row.textContent).toContain(en[`live.name.${name}`]);
        const value = row.querySelector<HTMLElement>("[tabindex='0']");
        if ("missing" in reading) {
          absent += 1;
          expect(row.textContent).toContain(en[reading.missing]);
          expect(row.textContent).not.toMatch(/\d/);
          expect(value).toBeNull();
          continue;
        }
        shown += 1;
        if (!value) throw new Error(`${name} cannot be focused`);
        const time = new Intl.DateTimeFormat("en", { timeStyle: "medium" }).format(reading.at);
        const about = document.getElementById(value.getAttribute("aria-describedby") ?? "");
        const labels = (value.getAttribute("aria-labelledby") ?? "")
          .split(" ")
          .map((id) => document.getElementById(id)?.textContent);
        expect(labels[0]).toBe(en[`live.name.${name}`]);
        expect(labels[1]).toBe(value.textContent);
        expect(about?.textContent).toContain(reading.source);
        expect(about?.textContent).toContain(time);
        const ways = [
          ["focus", "blur"],
          ["mouseenter", "mouseleave"],
        ] as const;
        for (const [show, hide] of ways) {
          expect(tooltip()).toBeNull();
          value.dispatchEvent(new Event(show));
          expect(tooltip()?.textContent).toContain(reading.source);
          expect(tooltip()?.textContent).toContain(time);
          value.dispatchEvent(new Event(hide));
          expect(tooltip()).toBeNull();
        }
        value.dispatchEvent(new Event("focus"));
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
        expect(tooltip()).toBeNull();
        value.dispatchEvent(new Event("blur"));
      }
    }
    expect(shown).toBeGreaterThan(10);
    expect(absent).toBeGreaterThan(3);

    // The sparkline is drawn with the chart tokens, as attributes, and says what it shows.
    const sparks = [...document.querySelectorAll("svg.lm-spark")];
    expect(sparks.length).toBeGreaterThan(0);
    for (const spark of sparks) {
      const strokes = [...spark.querySelectorAll("[stroke]")].map((el) =>
        el.getAttribute("stroke"),
      );
      expect(strokes.length).toBeGreaterThan(0);
      for (const stroke of strokes) expect(stroke).toMatch(/^var\(--desk-chart-\d+\)$/);
      expect(spark.outerHTML).not.toContain("style=");
      expect(spark.getAttribute("role")).toBe("img");
      expect(spark.getAttribute("aria-label")).toBeTruthy();
    }
  });

  it("under reduced motion a number changes without easing", async () => {
    const process = server();
    mounted = await mountLive({ servers: ["llama"], machine: { processes: [process] } });
    root.dataset.motion = "reduce";
    await mounted.begin();
    const { clock, live, pass } = mounted;
    const panels = await panelsOf(mounted);
    const key = live.latest()?.models[0]?.key ?? "";
    expect(key).toContain(OPENAI_MODEL.id);
    const panel = panels.of("card", key);
    document.body.append(panel);
    const text = () =>
      panel.querySelector("[data-reading='memory'] [data-source]")?.textContent ?? "";
    expect(text()).toBe("2 GB");

    process.rss = 4 * GIB;
    await pass(1000);
    expect(text()).toBe("4 GB");
    expect(frames).toEqual([]);

    // With full motion it gets there over the token's time, on the clock it is given.
    root.dataset.motion = "full";
    process.rss = 2 * GIB;
    await pass(1000);
    expect(text()).toBe("4 GB");
    expect(frames).toHaveLength(1);
    const draw = () => {
      for (const frame of frames.splice(0)) frame();
    };
    clock.advance(60);
    draw();
    const between = Number.parseFloat(text());
    expect(between).toBeGreaterThan(2);
    expect(between).toBeLessThan(4);
    expect(frames).toHaveLength(1);
    clock.advance(159);
    draw();
    expect(frames).toHaveLength(1);
    clock.advance(1);
    draw();
    expect(text()).toBe("2 GB");
    expect(frames).toEqual([]);

    // The same value read again leaves a number on its way alone. Motion turned off meanwhile: the
    // next frame is its last.
    process.rss = 4 * GIB;
    await pass(780);
    await pass(1000);
    expect(frames).toHaveLength(1);
    root.dataset.motion = "reduce";
    draw();
    expect(text()).toBe("4 GB");
    expect(frames).toEqual([]);
  });

  it("a panel up before its model's first reading shows with it", async () => {
    const sampleOf = (key: string): Sample => ({
      at: Date.UTC(2026, 10, 29, 9),
      answering: false,
      models: [{ key, name: key, server: "made up", readings: {} }],
    });
    let latest = sampleOf("other");
    let listen = (_sample: Sample) => {};
    const heard = () => listen(latest);
    const live = {
      latest: () => latest,
      points: () => [],
      on(listener: (sample: Sample) => void) {
        listen = listener;
        return () => true;
      },
      allow: async () => true,
    };
    const panels = createPanels({ live, messages: await words() });
    const panel = panels.of("engine", "new");
    document.body.append(panel);
    heard();
    expect(panel.hidden).toBe(true);
    latest = sampleOf("new");
    heard();
    expect(panel.hidden).toBe(false);
    expect(panels.of("engine", "new")).toBe(panel);

    // Off the page with its model gone, it is let go.
    panel.remove();
    latest = sampleOf("other");
    heard();
    expect(panels.of("engine", "new")).not.toBe(panel);
    panels.close();
  });
});

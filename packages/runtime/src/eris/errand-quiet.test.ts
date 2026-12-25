// @vitest-environment jsdom
// Her errands when her work is shown calm or off (ADR 0767): nothing flies, her label waits beside
// her as with reduced motion, and the window she uses glows at half, or not at all.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrainStep } from "../bridge/types";
import { Settings } from "../settings";
import type { ShellCtx } from "../shell/context";
import { Store, sampleState } from "../shell/state";
import { mountErrands } from "./errand";
import { THREADS_INTENSITY, THREADS_SETTINGS } from "./threads-settings";
import { GLOW_IN_MS, GLOW_OUT_MS } from "./visiting";

const TOOL: BrainStep = {
  kind: "tool",
  callId: "c1",
  command: "endue.mail.latest",
  provider: "endue.mail",
  title: "Latest mail",
};
const BACK: BrainStep = { ...TOOL, kind: "tool-result", ok: true };

/** An element laid out at `rect` in jsdom, which lays nothing out by itself. */
function at(el: HTMLElement, rect: { left: number; top: number; width: number; height: number }) {
  const box = { ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height };
  el.getBoundingClientRect = () => ({ ...box, x: box.left, y: box.top, toJSON: () => box });
  el.getClientRects = () => [box] as unknown as DOMRectList;
  return el;
}

describe("her errands, shown calm or off", () => {
  let shell: HTMLDivElement;
  let store: Store;
  let settings: Settings;
  let ctx: ShellCtx;
  /** Each animation's length, as it ends. */
  const frames: number[] = [];

  beforeEach(() => {
    frames.length = 0;
    store = new Store(sampleState("en", 0));
    shell = document.createElement("div");
    shell.className = "shell";
    const eris = document.createElement("div");
    eris.className = "eris";
    const body = at(document.createElement("div"), { left: 600, top: 40, width: 128, height: 138 });
    body.className = "eris-body";
    eris.append(body);
    shell.append(eris);
    const section = at(document.createElement("section"), {
      left: 100,
      top: 300,
      width: 400,
      height: 300,
    });
    section.className = "surface";
    section.dataset.surface = "w1";
    const app = at(document.createElement("section"), section.getBoundingClientRect());
    app.dataset.surface = "endue.mail";
    section.append(app);
    shell.append(section);
    document.body.append(shell);
    settings = new Settings();
    settings.setDefaults(THREADS_SETTINGS);
    ctx = {
      store,
      eris: { say: vi.fn(), setState: () => {} },
      ticker: {
        animate: (ms: number, _ease: unknown, update: (t: number) => void) => {
          update(1);
          frames.push(ms);
          return Promise.resolve();
        },
        add: (tick: (now: number) => unknown) => {
          tick(0);
          return () => {};
        },
      },
      reduced: () => false,
      runtime: { settings },
    } as unknown as ShellCtx;
  });

  afterEach(() => shell.remove());

  /** The first spark on the desk, once its errand is drawn. */
  const drawn = async () => {
    await vi.waitFor(() => expect(shell.querySelector(".errand")).not.toBeNull());
    return shell.querySelector<HTMLElement>(".errand");
  };

  it("calm: nothing flies, her label waits beside her and the window glows at half", async () => {
    settings.set(THREADS_INTENSITY, "calm");
    const errands = mountErrands(() => shell, ctx);
    errands.ask(Promise.resolve());
    errands.step(TOOL);
    expect((await drawn())?.style.transform).toContain("translate(814.0px, 73.0px)");
    expect(store.get().erisWindows).toEqual([{ id: "w1", glow: 0.5 }]);
    errands.step(BACK);
    await errands.finish();
    // She does not stop to read, no leg flies and nothing dwells: only the frame fades in and out.
    expect(frames).toEqual([0, GLOW_IN_MS, 0, 0, GLOW_OUT_MS, 0]);
  });

  it("off: her label still waits beside her, and no window glows", async () => {
    settings.set(THREADS_INTENSITY, "off");
    const errands = mountErrands(() => shell, ctx);
    errands.ask(Promise.resolve());
    errands.step(TOOL);
    expect((await drawn())?.style.transform).toContain("translate(814.0px, 73.0px)");
    expect(store.get().erisWindows).toEqual([]);
    errands.step(BACK);
    await errands.finish();
    expect(frames).not.toContain(GLOW_IN_MS);
  });
});

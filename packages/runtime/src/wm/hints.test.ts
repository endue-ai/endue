// An app's window hints (ADR 0226) from its manifest to its window on the canvas: the runtime's
// window host hands them to desk-wm (as WebAssembly) with the app's surface, and the window
// opens at the page's first size, stops at its smallest and keeps a size the app fixed.
import { describe, expect, it } from "vitest";
import { windowsOf } from "../shell/actions";
import { Store, sampleState } from "../shell/state";
import { appWindows } from "../surface/host";
import { windowHints } from "./hints";
import { testWindowManager } from "./testing";
import { takeDesk } from "./view";

const epoch = Date.parse("2026-11-15T09:00:00.000Z");
/** A window on the canvas is its title bar (36 px) and border (1 px a side) larger than its page. */
const framed = (w: number, h: number) => ({ w: w + 2, h: h + 38 });

async function adopted(
  window: Parameters<typeof windowHints>[0],
  { placement = "center", desk = { w: 1440, h: 900 } } = {},
) {
  const store = new Store(sampleState("en", epoch));
  const wm = testWindowManager(desk);
  wm.connect((published) => takeDesk(store, published));
  const host = appWindows(store, () => wm);
  host.adopt({ id: "example.app", title: "App", placement, window }, {} as HTMLElement);
  await wm.edit([]);
  const size = () => {
    const p = windowsOf(store.get()).find((w) => w.id === "example.app");
    return p && { w: p.w, h: p.h };
  };
  return { wm, size };
}

describe("an app's window hints", () => {
  it("reads the manifest's block as the window manager's hints", () => {
    expect(
      windowHints({
        size: { width: 480, height: 360 },
        minSize: { width: 320, height: 240 },
        resizable: false,
        opens: "out",
      }),
    ).toEqual({ size: { w: 480, h: 360 }, min: { w: 320, h: 240 }, fixed: true });
    expect(windowHints({ resizable: true, opens: "out" })).toBeUndefined();
    expect(windowHints(undefined)).toBeUndefined();
  });

  it("opens the window at the page's first size", async () => {
    const { size } = await adopted({ size: { width: 480, height: 360 } });
    expect(size()).toEqual(framed(480, 360));
  });

  it("stops a resize at the page's smallest size", async () => {
    const { wm, size } = await adopted({
      size: { width: 480, height: 360 },
      minSize: { width: 320, height: 240 },
    });
    wm.run({ op: "resize", dw: -1000, dh: -1000 }, "example.app");
    await wm.edit([]);
    expect(size()).toEqual(framed(320, 240));
  });

  it("leaves a window its app fixed at the size it opened with", async () => {
    const { wm, size } = await adopted({ size: { width: 480, height: 360 }, resizable: false });
    wm.run({ op: "resize", dw: 200, dh: 200 }, "example.app");
    await wm.edit([]);
    expect(size()).toEqual(framed(480, 360));
  });

  it("opens an app that asks for no size at a size to work in, and a side panel as a column", async () => {
    const work = async (w: number, h: number) =>
      (await adopted(undefined, { desk: { w, h } })).size();
    expect(await work(1600, 1000)).toEqual(framed(960, 640));
    expect(await work(1280, 800)).toEqual({ w: 942, h: 552 });
    // The app's smallest: the free area but for the room the next windows step into.
    expect(await work(1024, 500)).toEqual({ w: 716, h: 278 });
    const side = await adopted(undefined, { placement: "left" });
    expect(side.size()).toEqual(framed(400, 614));
  });
});

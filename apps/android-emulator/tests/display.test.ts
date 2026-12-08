import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createDisplay } from "../ui/display.js";

const decoded = vi.fn(async () => ({ width: 100, height: 200, close() {} }));
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("createImageBitmap", decoded);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The preview of a device whose screen is `screen.bytes`, on a canvas that takes a key. */
function preview() {
  const screen = { bytes: [1, 2, 3] };
  const on = new Map<string, (event: object) => void>();
  const canvas = {
    ownerDocument: { hidden: false, addEventListener() {}, removeEventListener() {} },
    getContext: () => ({ drawImage() {}, clearRect() {} }),
    addEventListener: (name: string, fn: (event: object) => void) => on.set(name, fn),
  };
  const capture = vi.fn(async () => ({
    arrayBuffer: async () => new Uint8Array(screen.bytes).buffer,
  }));
  const none = () => {};
  const android = { capture, key: async () => {}, bindTransport: (s: AbortSignal) => s };
  const display = createDisplay(canvas, android, none, none, none);
  display.select({ serial: "emulator-5554", signal: new AbortController().signal });
  const press = () => on.get("keydown")?.({ key: "Enter", preventDefault: none });
  /** How many times the screen was captured in `ms`. */
  const during = async (ms: number) => {
    const before = capture.mock.calls.length;
    await vi.advanceTimersByTimeAsync(ms);
    return capture.mock.calls.length - before;
  };
  return { screen, display, press, during };
}

it("captures an unchanged screen once a second and decodes it once", async () => {
  const { display, during } = preview();
  decoded.mockClear();
  expect(await during(60_000)).toBeLessThan(70);
  expect(decoded).toHaveBeenCalledTimes(1);
  display.dispose();
});

it("captures at full pace again after an input and once the screen changes", async () => {
  const { screen, display, press, during } = preview();
  await during(60_000);
  press();
  expect(await during(60)).toBe(1);

  await during(60_000);
  screen.bytes = [1, 2, 4];
  await during(1000);
  let n = 0;
  const moving = setInterval(() => {
    screen.bytes = [n++ % 256, n % 256, n % 7];
  }, 10);
  await during(1000);
  expect(await during(600)).toBe(10);
  clearInterval(moving);

  await during(60_000);
  display.wake();
  expect(await during(60)).toBe(1);
  display.dispose();
});

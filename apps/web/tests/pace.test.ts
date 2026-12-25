// @vitest-environment jsdom
// Gathering what a huge page uses in small steps: the styles cleaned and the pauses are counted.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanStyle } from "../ui/css.js";
import { startPage } from "../ui/page.js";

vi.mock("../ui/css.js", async (original) => {
  const real = await original<typeof import("../ui/css.js")>();
  return { ...real, cleanStyle: vi.fn(real.cleanStyle) };
});

const NONE = { base: "file:///page.html", load: async () => "missing" as const };
const styled = (count: number, style: (i: number) => string) =>
  Array.from({ length: count }, (_, i) => `<p style="${style(i)}">${i}</p>`).join("");
const start = (text: string, options = {}) =>
  startPage({ text, mime: "text/html", resolver: NONE }, document, options);

let pauses = 0;
let onPause = () => {};
beforeEach(() => {
  pauses = 0;
  onPause = () => {};
  vi.mocked(cleanStyle).mockClear();
  // Every look at the clock is 10 ms later.
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => (now += 10));
  vi.stubGlobal(
    "MessageChannel",
    class extends MessageChannel {
      constructor() {
        super();
        pauses++;
        onPause();
      }
    },
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("cleans a style that many elements repeat once", async () => {
  const page = await start(styled(200, () => "color: red"));
  expect(cleanStyle).toHaveBeenCalledTimes(1);
  await page.all();
  const drawn = [...page.root.querySelectorAll("p")];
  expect(drawn.map((p) => p.getAttribute("style"))).toEqual(Array(200).fill("color: red"));
});

it("pauses between the elements of a page", async () => {
  await start(styled(200, (i) => `width: ${i}px`));
  expect(cleanStyle).toHaveBeenCalledTimes(200);
  expect(pauses).toBeGreaterThan(50);
});

it("stops gathering when the page is cancelled", async () => {
  const job = new AbortController();
  onPause = () => job.abort();
  const text = styled(200, (i) => `width: ${i}px`);
  await expect(start(text, { signal: job.signal })).rejects.toThrow();
  expect(vi.mocked(cleanStyle).mock.calls.length).toBeLessThan(10);
});

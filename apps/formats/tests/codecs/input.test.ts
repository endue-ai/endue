import { Input, inputSeekable } from "@endue-ai/formats/codecs/input.js";
import { afterEach, describe, expect, it, vi } from "vitest";

const KB = 1024;

/** An input of `count` chunks of 1 KB, chunk i filled with i. */
function chunks(count: number) {
  let i = 0;
  return new Input(async () => (i < count ? new Uint8Array(KB).fill(i++) : null));
}

/** The bytes copied with TypedArray.set until the test ends. */
function copied() {
  const set = vi.spyOn(Object.getPrototypeOf(Uint8Array.prototype) as Uint8Array, "set");
  return () => set.mock.calls.reduce((n, [from]) => n + (from as ArrayLike<number>).length, 0);
}

afterEach(() => vi.restoreAllMocks());

describe("the decoders' input", () => {
  it("reads many chunks as one run of bytes, copying each a fixed number of times", async () => {
    const input = chunks(256);
    expect(await input.need(10)).toBe(true);
    input.take(10);
    const bytes = copied();
    const got = await input.read(256 * KB - 20);
    expect(bytes()).toBeLessThan(3 * 256 * KB);
    expect([got[0], got[KB - 10], got[255 * KB]]).toEqual([0, 1, 255]);
    expect(input.offset).toBe(256 * KB - 10);
    expect(await input.need(10)).toBe(true);
    expect(await input.need(11)).toBe(false);
    expect([...input.take(10)]).toEqual(Array(10).fill(255));
  });

  it("skips without joining what it skips", async () => {
    const input = chunks(256);
    const bytes = copied();
    await input.skip(255 * KB + 1);
    expect(bytes()).toBeLessThanOrEqual(256 * KB);
    expect(input.offset).toBe(255 * KB + 1);
    expect([...(await input.read(2))]).toEqual([255, 255]);
    await expect(input.skip(KB)).rejects.toThrow("ends early");
  });

  it("asks a seekable source for a long read at once", async () => {
    const read = vi.fn(async (_at: number, length: number) => new Uint8Array(length));
    const input = inputSeekable({ size: 4 * KB * KB, read });
    await input.skip(KB);
    await input.read(2 * KB * KB);
    expect(read.mock.calls).toEqual([[KB, 2 * KB * KB]]);
  });
});

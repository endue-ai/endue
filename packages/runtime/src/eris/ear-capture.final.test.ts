/**
 * The ear keeps how a line's final words compared with the words that stood when it closed (ADR
 * 0878), also when they come after the line went on without them.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { openMic } from "./ear";
import { FINAL_WORDS_MS, QUICK_FINAL_MS } from "./ear-capture";
import { asEar, fakeMic } from "./mic-test";

afterEach(() => vi.useRealTimers());

describe("how the final words compared with what stood", () => {
  it("final words that come after the line went on are compared with what stood", async () => {
    vi.useFakeTimers();
    const mic = fakeMic();
    const ear = asEar(await openMic("en", undefined, mic.audio));
    mic.heard("open my mail");
    const closed = ear.close();
    await vi.advanceTimersByTimeAsync(QUICK_FINAL_MS + 10);
    await expect(closed).resolves.toBe("open my mail");
    // Nothing to tell until they come.
    expect(ear.final?.()).toBeUndefined();
    mic.heard("Open my mail.", true);
    expect(ear.final?.()).toBe("same");
  });

  it("final words that change the line say so, and the line keeps the words it went with", async () => {
    vi.useFakeTimers();
    const mic = fakeMic();
    const ear = asEar(await openMic("en", undefined, mic.audio));
    mic.heard("call mom");
    const closed = ear.close();
    await vi.advanceTimersByTimeAsync(QUICK_FINAL_MS + 10);
    mic.heard("Call Tom.", true);
    await expect(closed).resolves.toBe("call mom");
    expect(ear.final?.()).toBe("changed");
  });

  it("final words that come in time win, and are compared too", async () => {
    const mic = fakeMic();
    const ear = asEar(await openMic("ko", undefined, mic.audio));
    mic.heard("내일 일정");
    const closed = ear.close();
    mic.heard("내일 일정 알려줘.", true);
    await expect(closed).resolves.toBe("내일 일정 알려줘.");
    expect(ear.final?.()).toBe("changed");
  });

  it("final words before the line closed are no comparison", async () => {
    const mic = fakeMic();
    const ear = asEar(await openMic("en", undefined, mic.audio));
    mic.heard("open my mail", true);
    await expect(ear.close()).resolves.toBe("open my mail");
    expect(ear.final?.()).toBeUndefined();
  });

  it("with no words standing, nothing is compared", async () => {
    vi.useFakeTimers();
    const mic = fakeMic();
    const ear = asEar(await openMic("en", undefined, mic.audio));
    const closed = ear.close();
    mic.heard("open my mail", true);
    await vi.advanceTimersByTimeAsync(FINAL_WORDS_MS);
    await expect(closed).resolves.toBe("open my mail");
    expect(ear.final?.()).toBeUndefined();
  });

  it("only the first final words after the close count", async () => {
    vi.useFakeTimers();
    const mic = fakeMic();
    const ear = asEar(await openMic("en", undefined, mic.audio));
    mic.heard("open my mail");
    void ear.close();
    await vi.advanceTimersByTimeAsync(QUICK_FINAL_MS + 10);
    mic.heard("Open my mail.", true);
    mic.heard("Open my mails.", true);
    expect(ear.final?.()).toBe("same");
  });
});

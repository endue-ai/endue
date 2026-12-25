/**
 * The line's last eight seconds for the line-end model (ADR 0880): kept as 16 kHz in memory, the
 * newest sample last, from any input rate, past eight seconds and past her name only.
 */
import { describe, expect, it } from "vitest";
import type { ShellBridge } from "../bridge/types";
import { openMic } from "./ear";
import { captureEar } from "./ear-capture";
import { asEar, fakeMic } from "./mic-test";
import { TAIL_SAMPLES, TailAudio } from "./turn-sight";

/** `n` samples counting up from `from`, wrapping in LINEAR16. */
const counting = (from: number, n: number) =>
  Int16Array.from({ length: n }, (_, i) => ((from + i) % 30_000) - 15_000);

describe("the line's last eight seconds", () => {
  it("keeps them in order, the newest last, however the frames fall on the ring", () => {
    const tail = new TailAudio();
    expect(tail.samples()).toHaveLength(0);
    tail.add(counting(0, 320), 16_000);
    expect(tail.samples()).toEqual(counting(0, 320));
    // Past eight seconds, in frames that do not divide the ring.
    let at = 320;
    for (; at < TAIL_SAMPLES + 5_000; at += 333) tail.add(counting(at, 333), 16_000);
    const kept = tail.samples();
    expect(kept).toHaveLength(TAIL_SAMPLES);
    expect(kept).toEqual(counting(at - TAIL_SAMPLES, TAIL_SAMPLES));
    // One frame longer than the ring keeps its own end.
    const long = new TailAudio();
    long.add(counting(7, TAIL_SAMPLES + 10), 16_000);
    expect(long.samples()).toEqual(counting(17, TAIL_SAMPLES));
  });

  it("is 16 kHz from a 48 kHz microphone", () => {
    const tail = new TailAudio();
    tail.add(new Int16Array(960).fill(300), 48_000);
    expect(tail.samples()).toEqual(new Int16Array(320).fill(300));
  });

  it("is what the ear keeps, past nine seconds, and after her name only", async () => {
    const mic = fakeMic();
    const ear = asEar(await openMic("ko", undefined, mic.audio));
    for (let i = 0; i < 9 * 50; i++) mic.frame(counting(i * 320, 320), -12);
    expect(ear.tail?.()).toEqual(counting(9 * 16_000 - TAIL_SAMPLES, TAIL_SAMPLES));
    const wake = fakeMic();
    const capture = wake.audio.capture as NonNullable<ShellBridge["audio"]["capture"]>;
    const named = asEar(await captureEar(capture, "ko", { onWake: () => {} }));
    wake.frame(counting(0, 320), -12);
    expect(named.tail?.()).toHaveLength(0);
    wake.options()?.onWake?.(0.9);
    wake.frame(counting(5, 320), -12);
    expect(named.tail?.()).toEqual(counting(5, 320));
  });
});

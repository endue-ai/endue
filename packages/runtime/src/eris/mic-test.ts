// The bridge microphone the ear tests play. It is not a test file itself.
import { expect, vi } from "vitest";
import type { CaptureFrame, CaptureOptions, MicCapture, ShellBridge } from "../bridge/types";
import type { Ear } from "./talk-types";

type Refusal = "unheard" | "speech-refused" | null;

/** A bridge microphone the test plays: it hands frames and words to the ear's listeners. */
export function fakeMic(refuse: Refusal | false = false) {
  let onFrame: ((frame: CaptureFrame) => void) | undefined;
  let onEnded: (() => void) | undefined;
  let options: CaptureOptions | undefined;
  const stop = vi.fn(async () => {});
  const audio: ShellBridge["audio"] = {
    levels: () => ({ user: [], eris: [] }),
    capture: vi.fn(
      async (listener: (frame: CaptureFrame) => void, ended?: () => void, o?: CaptureOptions) => {
        if (refuse !== false) return refuse;
        onFrame = listener;
        onEnded = ended;
        options = o;
        return { captureId: "c1", stop } satisfies MicCapture;
      },
    ),
  };
  const frame = (samples: Int16Array, rmsDb: number, sampleRate = 16000) =>
    onFrame?.({ samples, sampleRate, rmsDb, peakDb: rmsDb + 3, atMs: 0 });
  const heard = (text: string, final = false) => options?.onHeard?.(text, final);
  return { audio, stop, frame, heard, end: () => onEnded?.(), options: () => options };
}

/** The ear `openMic` gave, which these tests expect to be one. */
export const asEar = (opened: unknown): Ear => {
  expect(typeof opened).toBe("object");
  expect(opened).not.toBeNull();
  return opened as Ear;
};

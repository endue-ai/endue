// Her name over the core (#1120, ADR 0503): audio.wake.learn with one saying as LINEAR16 in base64,
// and audio.wake.forget, both as the runtime under the wake-word scope.
import type { BridgeClient } from "@endue-ai/bridge";
import type { ShellBridge } from "@endue-ai/runtime";

type WakeWord = NonNullable<ShellBridge["audio"]["wake"]>;

/** The scope a wake capture and her sayings need. */
export const MIC_WAKE = { permission: "audio:capture", wakeWord: true } as const;

/** LINEAR16 little-endian as base64, as audio.wake.learn takes it. */
export function pcmOf(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) view.setInt16(i * 2, samples[i] ?? 0, true);
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export function wakeWord(core: BridgeClient): WakeWord {
  return {
    async learn(samples) {
      const { sayings } = await core.call("audio.wake.learn", {
        pcm: pcmOf(samples),
        scope: MIC_WAKE,
      });
      return sayings;
    },
    async forget() {
      await core.call("audio.wake.forget", { scope: MIC_WAKE });
    },
  };
}

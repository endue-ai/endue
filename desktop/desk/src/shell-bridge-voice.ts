// The microphone and her voice over the core, as the runtime: audio.capture with its frames, words
// and end (ADR 0245, ADR 0406), and audio.play / audio.hush / audio.played, her lines through the
// desk's own output, where an echo capture takes them out and the person can cut in (ADR 0610).
import type { BridgeClient } from "@endue-ai/bridge";
import type { ShellBridge } from "@endue-ai/runtime";
import { MIC_WAKE, pcmOf } from "./shell-bridge-wake";

type Audio = Required<ShellBridge["audio"]>;
type CaptureInForce = Parameters<Parameters<Audio["captures"]>[0]>[0][number];

const MIC = { permission: "audio:capture" } as const;
/** The longest `text` audio.play takes. */
const MAX_TEXT = 8000;

/** LINEAR16 little-endian from base64, as audio.frame carries it. */
function samplesOf(pcm: string): Int16Array {
  const bytes = Uint8Array.from(atob(pcm), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  return Int16Array.from({ length: bytes.length >> 1 }, (_, i) => view.getInt16(i * 2, true));
}

/**
 * The microphone as the runtime (ADR 0245): a capture with its frames and its end, and every
 * capture in force, followed from the start so a listener that comes later hears the list now.
 */
export function microphone(
  core: BridgeClient,
): Pick<Audio, "capture" | "captures" | "stopCapture"> {
  const stopCapture = async (captureId: string) => {
    await core.call("audio.capture.stop", { captureId, scope: MIC });
  };
  let inForce: readonly CaptureInForce[] = [];
  const listeners = new Set<(captures: readonly CaptureInForce[]) => void>();
  core.onEvent((event) => {
    if (event.event !== "audio.capturing") return;
    inForce = event.data.captures;
    for (const listener of listeners) listener(inForce);
  });
  return {
    async capture(onFrame, onEnded, options) {
      let captureId: string;
      let echo: boolean | undefined;
      const transcribe = options?.transcribe;
      try {
        ({ captureId, echo } = await core.call("audio.capture.start", {
          scope: options?.wakeWord ? MIC_WAKE : MIC,
          ...(options?.wakeWord ? { wakeWord: true } : {}),
          ...(transcribe ? { transcribe } : {}),
          ...(options?.echo ? { echo: true } : {}),
        }));
      } catch (e) {
        // With words asked for, the core says why none can be had; no microphone opened (ADR 0406).
        const code = (e as { code?: string }).code;
        // A wake capture before any saying of her name is learned (ADR 0503).
        if (options?.wakeWord && code === "not_found") return "unlearned";
        if (transcribe && code === "unsupported") return "unheard";
        if (transcribe && code === "forbidden") return "speech-refused";
        return null;
      }
      // The core finishes recognition on stop. Its final words precede audio.ended,
      // but bridge events can arrive after the stop reply. Drop live frames immediately
      // and keep only this capture's final result for the ear's existing two-second wait.
      let stopping: Promise<void> | undefined;
      let finished = false;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const close = () => {
        finished = true;
        clearTimeout(timeout);
        off();
      };
      const off = core.onEvent((event) => {
        if (event.event === "audio.ended" && event.data.captureId === captureId) {
          close();
          if (!stopping) onEnded?.();
          return;
        }
        if (event.event === "audio.heard" && event.data.captureId === captureId) {
          if (stopping && !event.data.final) return;
          if (stopping) close();
          options?.onHeard?.(event.data.text, event.data.final);
          return;
        }
        if (stopping) return;
        if (event.event === "audio.wake" && event.data.captureId === captureId) {
          options?.onWake?.(event.data.confidence);
          return;
        }
        if (event.event !== "audio.frame" || event.data.captureId !== captureId) return;
        const { pcm, sampleRate, rmsDb, peakDb, atMs } = event.data;
        onFrame({ samples: samplesOf(pcm), sampleRate, rmsDb, peakDb, atMs });
      });
      return {
        captureId,
        ...(echo !== undefined ? { echo } : {}),
        stop() {
          if (stopping) return stopping;
          if (finished) return Promise.resolve();
          if (transcribe && options?.onHeard) timeout = setTimeout(close, 2000);
          else close();
          stopping = Promise.resolve()
            .then(() => stopCapture(captureId))
            .catch(close);
          return stopping;
        },
      };
    },
    captures(listener) {
      listeners.add(listener);
      listener(inForce);
      return () => listeners.delete(listener);
    },
    stopCapture,
  };
}

/** Her lines through the desk's own output (ADR 0610): pieces in, how each line ended out. */
export function voiceOut(core: BridgeClient): Audio["out"] {
  return {
    async play(line, samples, sampleRate, last, text) {
      await core.call("audio.play", {
        line,
        pcm: pcmOf(samples),
        sampleRate,
        last,
        ...(text ? { text: text.slice(0, MAX_TEXT) } : {}),
      });
    },
    async hush() {
      await core.call("audio.hush", {});
    },
    onPlayed(listener) {
      return core.onEvent((event) => {
        if (event.event !== "audio.played") return;
        const { line, reason, heard } = event.data;
        listener({ line, reason, ...(heard !== undefined ? { heard } : {}) });
      });
    },
  };
}

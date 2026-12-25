/**
 * Eris's body for a UI app's own page (ADR 0570): the shell's scene, her three shells of dots and
 * her voice cloud, on the page's animation frames. scripts/eris-figure.mjs bundles this file into
 * apps/eris/ui/vendor/figure.js, which the first run shows her with (apps/eris/ui/orb.js). Her
 * island over other apps draws her at the size of a control, as the talk line does (`orb.ts`,
 * apps/eris/ui/hud.js, ADR 0846).
 */
import { syllablePulses } from "./mouth";
import { createScene } from "./scene";
import type { ErisState } from "./states";
import { type Cue, PULSE_TO_RIM_MS, Voice } from "./voice";

export { erisOrb } from "./orb";
export type { ErisState };

export interface BodyOptions {
  /** How many times larger than her 128×138 box the page shows her; her canvases draw that fine. */
  resolution?: number;
  /** Reduced motion: nothing turns or floats, and no frame runs while she is quiet. */
  reduced?: boolean;
}

export interface Body {
  /** `.eris-body`, her box of 128×138 with the cloud reaching past it; the page places and scales it. */
  el: HTMLElement;
  set(state: ErisState): void;
  /** Her voice leaves her core once a syllable of `text`, from now, at `msPerChar` a letter. */
  speak(text: string, msPerChar?: number): void;
  /**
   * A recording of her plays from now, as the shell moves her with her own voice: a pulse leaves her
   * core at each of `pulses` (ms), and her rings follow `level`, her loudness every `frameMs`, one
   * digit 0-9 a frame. `stop` ends it early.
   */
  say(pulses: readonly number[], level: string, frameMs: number): void;
  /** Her recording stopped: no more pulses, her rings settle. */
  hush(): void;
  /** The person's voice, 0 silent to 1 near: it comes in through her cloud. */
  hear(level: number): void;
  /** The theme changed: read her colours again. */
  restyle(): void;
  dispose(): void;
}

const CUES: Partial<Record<ErisState, Cue>> = { listening: "listen", thinking: "think" };
const BANDS = 9;
/** A voice is stronger in its low and middle bands than in its highest. */
const SHAPE = [0.7, 0.9, 1, 1, 0.95, 0.85, 0.7, 0.5, 0.35];

/** When each word of `text` starts, at `msPerChar` a letter (as the shell's browser bridge spreads it). */
function wordTimes(text: string, msPerChar: number) {
  const out: { word: string; at: number }[] = [];
  let chars = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    out.push({ word, at: chars * msPerChar });
    chars += word.length + 1;
  }
  return out;
}

export function mountBody(options: BodyOptions = {}): Body {
  const reduced = options.reduced ?? false;
  const voice = new Voice();
  let state: ErisState = "idle";
  let user = new Array<number>(BANDS).fill(0);
  const silent = new Array<number>(BANDS).fill(0);
  /** The recording she says now: when it started, its loudness a frame. */
  let voiced: { start: number; level: string; frameMs: number } | null = null;
  const erisLevels = (now: number) => {
    if (!voiced) return silent;
    const i = Math.floor((now - voiced.start) / voiced.frameMs);
    if (i >= voiced.level.length) {
      voiced = null;
      return silent;
    }
    const v = i < 0 ? 0 : Number(voiced.level[i] ?? 0) / 9;
    return SHAPE.map((s) => s * v);
  };
  // She reads her colours where she stands, so the page can give her its own (soul-text.css).
  let body: HTMLElement | undefined;
  const scene = createScene(state, performance.now(), options.resolution ?? 1, () =>
    body?.isConnected ? body : document.documentElement,
  );
  body = scene.body;
  let frame = 0;
  let disposed = false;

  const tick = (now: number) => {
    frame = 0;
    if (disposed) return;
    const eris = erisLevels(now);
    const rings = voice.update(now, { user, eris }, reduced, CUES[state] ?? "none");
    scene.update(state, "balanced", rings, now, reduced);
    scene.body.dataset.state = state;
    const quiet = state === "idle" && rings.mode === "idle" && !voiced;
    if (!(reduced && quiet)) wake();
  };
  function wake() {
    if (!frame && !disposed) frame = requestAnimationFrame(tick);
  }
  wake();

  return {
    el: scene.body,
    set(next) {
      state = next;
      wake();
    },
    speak(text, msPerChar = 55) {
      const start = performance.now() + PULSE_TO_RIM_MS;
      const pulses = syllablePulses(wordTimes(text, msPerChar), msPerChar);
      voice.speak(
        pulses.map((at) => start + at),
        0.75,
      );
      wake();
    },
    say(pulses, level, frameMs) {
      const start = performance.now();
      voice.speak(
        pulses.map((at) => start + at),
        0.75,
      );
      voiced = { start, level, frameMs };
      wake();
    },
    hush() {
      voice.hush(performance.now());
      voiced = null;
      wake();
    },
    hear(level) {
      const v = Math.min(1, Math.max(0, level));
      user = SHAPE.map((s) => s * v);
      wake();
    },
    restyle() {
      scene.restyle();
      wake();
    },
    dispose() {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      scene.body.remove();
    },
  };
}

/**
 * Her voice cloud (ADR 0570): three sheets of ordered strands of particles around her body. A voice
 * ripples them, each of the nine bands as a wave of its own length: the person's from the outermost
 * sheet in, in the silver violet of her moon; her own from the nearest sheet out, in her gold. It
 * draws in while she listens, closes on her while she thinks, and at rest only breathes. The model
 * is stepped with the time that passed; the painter draws what it holds.
 */
import { BODY, type Geometry } from "./draw";
import { random } from "./mesh";
import { blend, ink, type Palette, tonesOf } from "./palette";
import type { Look } from "./states";
import type { RingFrame } from "./voice";

/** The cloud's own canvas: a square around her body, her centre in its middle. */
export const CLOUD: Geometry = { width: 232, height: 232, cx: 116, cy: 116, R: BODY.R };

const TAU = 2 * Math.PI;
/** Lengths below are shares of R; they were drawn for a sphere of R 102. */
const DRAWN_AT = 102;
/**
 * The sheets, the nearest her first: the radius, how wide its ribbon is and how many times it
 * turns over round her, how fast it twists and drifts (radians a second), and how fast the light
 * sweeps it while she thinks.
 */
export const SHEETS = [
  { r: 1.42, w: 9 / DRAWN_AT, lobes: 2, twist: 0.26, drift: 0.05, sweep: 2.4 },
  { r: 1.6, w: 11 / DRAWN_AT, lobes: 3, twist: -0.21, drift: -0.04, sweep: -1.9 },
  { r: 1.78, w: 13 / DRAWN_AT, lobes: 2, twist: 0.16, drift: 0.03, sweep: 1.5 },
] as const;
/** Strands to a sheet, particles to a strand, and the angles a sheet's wave is worked out at. */
export const STRANDS = 7;
export const PER_STRAND = 120;
const STEPS = 256;
/** Per band: how many waves go round her, how high one is at full strength, how fast it runs. */
const WAVES = [2, 3, 4, 5, 7, 9, 12, 15, 19];
const HEIGHT = [13, 11, 9, 7.5, 6, 5, 4, 3.2, 2.6].map((px) => px / DRAWN_AT);
const PACE = [0.9, -1.1, 1.3, -1.6, 1.9, -2.3, 2.7, -3.1, 3.6];
/** Her own voice comes as one strength: it is spread over the bands as speech is. */
const SPOKEN = [0.55, 0.85, 1, 0.9, 0.7, 0.5, 0.35, 0.22, 0.12];
/** A wave this high, in R, is a full crest: its particles are at their brightest and largest. */
const CREST = 11 / DRAWN_AT;

interface Sheet {
  /** Per particle: its angle, where across the ribbon its strand lies (-0.5..0.5), how far it
   * strays (px), its opacity and its size (px). */
  th: Float32Array;
  across: Float32Array;
  stray: Float32Array;
  alpha: Float32Array;
  size: Float32Array;
  /** Per band, where its wave starts. */
  starts: number[];
  twist: number;
  turn: number;
  sweep: number;
  /** This frame: the wave's height at each step (in R), the sheet's size, how loud it is. */
  wave: Float32Array;
  scale: number;
  energy: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const mean = (a: readonly number[], from: number, to: number) => {
  let sum = 0;
  for (let b = from; b <= to; b++) sum += a[b] ?? 0;
  return sum / (to - from + 1);
};
/** How loud nine bands are together, as a voice is heard: the middle bands count most. */
export const energy = (bands: readonly number[]) =>
  Math.min(1, mean(bands, 0, 2) * 0.5 + mean(bands, 3, 6) * 0.6 + mean(bands, 7, 8) * 0.3);

export class Cloud {
  readonly sheets: Sheet[];
  #run = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  #seconds = 0;

  constructor(seed = 101) {
    const rand = random(seed);
    const count = STRANDS * PER_STRAND;
    this.sheets = SHEETS.map(() => {
      const sheet: Sheet = {
        th: new Float32Array(count),
        across: new Float32Array(count),
        stray: new Float32Array(count),
        alpha: new Float32Array(count),
        size: new Float32Array(count),
        starts: [],
        twist: 0,
        turn: 0,
        sweep: 0,
        wave: new Float32Array(STEPS),
        scale: 1,
        energy: 0,
      };
      for (let strand = 0; strand < STRANDS; strand++) {
        for (let i = 0; i < PER_STRAND; i++) {
          const k = strand * PER_STRAND + i;
          sheet.th[k] = ((i + (strand % 2) * 0.5 + (rand() - 0.5) * 0.5) / PER_STRAND) * TAU;
          sheet.across[k] = strand / (STRANDS - 1) - 0.5;
          sheet.stray[k] = (rand() - 0.5) * 0.8;
          sheet.alpha[k] = 0.55 + rand() * 0.45;
          sheet.size[k] = 0.75 + rand() * 0.45;
        }
      }
      sheet.twist = rand() * TAU;
      sheet.turn = rand() * TAU;
      sheet.sweep = rand() * TAU;
      sheet.starts = WAVES.map(() => rand() * TAU);
      return sheet;
    });
  }

  /**
   * Step by `elapsed` ms with the sound at each sheet. Reduced motion (`still`) moves nothing: a
   * voice only brightens the sheet it passes.
   */
  update(
    elapsed: number,
    sound: RingFrame["cloud"],
    look: Pick<Look, "hear" | "mull">,
    still = false,
  ): void {
    const dt = still ? 0 : clamp(elapsed, 0, 100) / 1000;
    this.#seconds += dt;
    const t = this.#seconds;
    for (let b = 0; b < WAVES.length; b++) this.#run[b] = (this.#run[b] ?? 0) + (PACE[b] ?? 0) * dt;
    const breath = still ? 0 : 0.012 * Math.sin((TAU * t) / 4.5);
    this.sheets.forEach((sheet, s) => {
      const shape = SHEETS[s] ?? SHEETS[0];
      const user = sound.user[s] ?? [];
      const hers = clamp(sound.eris[s] ?? 0, 0, 1);
      const level = WAVES.map((_, b) => Math.min(1.2, hers * (SPOKEN[b] ?? 0) + (user[b] ?? 0)));
      sheet.energy = Math.max(hers, energy(user));
      sheet.twist += shape.twist * (1 + 3 * look.mull) * dt;
      sheet.turn += shape.drift * (1 + 2 * look.mull) * dt;
      sheet.sweep += shape.sweep * dt;
      const pushed = still ? 0 : 0.06 * hers * mean(SPOKEN, 0, 2) - 0.03 * mean(user, 0, 2);
      sheet.scale = 1 + breath - 0.045 * look.hear - 0.11 * look.mull + pushed;
      const calm = (1 - 0.5 * look.mull) / DRAWN_AT;
      for (let i = 0; i < STEPS; i++) {
        if (still) {
          sheet.wave[i] = 0;
          continue;
        }
        const th = (i / STEPS) * TAU;
        let v =
          calm *
          (2.2 * Math.sin(3 * th + 0.35 * t + s * 1.7) +
            1.4 * Math.sin(5 * th - 0.27 * t + s * 2.9));
        for (let b = 0; b < WAVES.length; b++) {
          const l = level[b] ?? 0;
          if (l > 0.004) {
            v +=
              l *
              (HEIGHT[b] ?? 0) *
              Math.sin((WAVES[b] ?? 0) * th + (this.#run[b] ?? 0) + (sheet.starts[b] ?? 0));
          }
        }
        sheet.wave[i] = v;
      }
    });
  }
}

/** Per sheet, how loud it is, to two places: the person's voice negative, hers positive. */
export function cloudLevels(sound: RingFrame["cloud"]): string {
  return SHEETS.map((_, s) => {
    const [theirs, hers] = [energy(sound.user[s] ?? []), sound.eris[s] ?? 0];
    return ((hers >= theirs ? hers : -theirs) * 100).toFixed(2);
  }).join(" ");
}

/** Clear the cloud's canvas and paint the cloud as it stands. */
export function paintCloud(
  ctx: CanvasRenderingContext2D,
  cloud: Cloud,
  look: Look,
  palette: Palette,
  g: Geometry,
): void {
  ctx.clearRect(0, 0, g.width, g.height);
  const tones = tonesOf(palette, look.lines);
  cloud.sheets.forEach((sheet, s) => {
    const shape = SHEETS[s] ?? SHEETS[0];
    // Hers: her gold, paler sheet by sheet. The person's: the silver violet of her moon.
    const own = blend(tones.line, tones.dot, 0.18 + 0.2 * s);
    const theirs = s === 1 ? tones.voice : blend(tones.voice, tones.crest, 0.5);
    ctx.fillStyle = ink(blend(own, theirs, look.hear));
    const base = 0.17 + 0.06 * (2 - s) + 0.46 * sheet.energy;
    const r0 = shape.r * g.R * sheet.scale;
    const wide = shape.w * g.R;
    for (let k = 0; k < sheet.th.length; k++) {
      let th = (sheet.th[k] ?? 0) + sheet.turn;
      th -= Math.floor(th / TAU) * TAU;
      const wave = (sheet.wave[Math.floor((th / TAU) * STEPS) % STEPS] ?? 0) * g.R;
      const across = sheet.across[k] ?? 0;
      const crest = clamp(Math.abs(wave) / (CREST * g.R), 0, 1);
      const radius =
        r0 +
        across * wide * Math.cos(shape.lobes * th + sheet.twist) +
        (sheet.stray[k] ?? 0) +
        wave * (1 + 0.5 * across);
      let alpha = (base + 0.42 * crest) * (sheet.alpha[k] ?? 0);
      if (look.mull > 0.01) {
        // While she thinks a light sweeps each sheet, and the rest of it dims.
        const lit = Math.cos(th - sheet.sweep);
        alpha *= 1 - 0.5 * look.mull + look.mull * 1.5 * (lit > 0 ? lit ** 8 : 0);
      }
      const size = (sheet.size[k] ?? 0) * (0.85 + 0.6 * crest);
      ctx.globalAlpha = clamp(alpha * look.brightness, 0, 1);
      ctx.fillRect(
        g.cx + radius * Math.cos(th) - size / 2,
        g.cy + radius * Math.sin(th) - size / 2,
        size,
        size,
      );
    }
  });
  ctx.globalAlpha = 1;
}

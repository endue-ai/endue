/**
 * Her small stars (ADR 0570): three points of light that circle her on tilted orbits no one sees,
 * through her voice cloud, in front of her body and behind it. They are drawn above her, so one on
 * the far half of its orbit is left out where her body would hide it. Dysnomia and her helpers'
 * moons are the scene's own (satellites.ts).
 */
import type { Geometry } from "./draw";
import { ink, type Palette, type Tones, tonesOf } from "./palette";
import type { Look } from "./states";

const TAU = 2 * Math.PI;
const DRAWN_AT = 102;
const DEG = Math.PI / 180;

/** Each star: its orbit's half axes (in R) and tilt, one round in ms, where it starts (0..1), its
 * radius in px and what it is drawn in. */
export const STARS: readonly {
  rx: number;
  ry: number;
  tilt: number;
  period: number;
  start: number;
  r: number;
  tone: keyof Pick<Tones, "dot" | "voice" | "line">;
}[] = [
  {
    rx: 170 / DRAWN_AT,
    ry: 74 / DRAWN_AT,
    tilt: 22 * DEG,
    period: 18_000,
    start: 0.5,
    r: 1.3,
    tone: "dot",
  },
  {
    rx: 186 / DRAWN_AT,
    ry: 36 / DRAWN_AT,
    tilt: -6 * DEG,
    period: 25_000,
    start: 0.85,
    r: 1,
    tone: "voice",
  },
  {
    rx: 128 / DRAWN_AT,
    ry: 100 / DRAWN_AT,
    tilt: 62 * DEG,
    period: 15_000,
    start: 0.35,
    r: 0.9,
    tone: "line",
  },
];

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/**
 * Where each star is at `now`, from her centre in R, and how far it is on the near half of its
 * orbit (-1 the far side … 1 the near). Reduced motion (`still`) keeps each where it starts.
 */
export function starsAt(now: number, still = false) {
  return STARS.map((star) => {
    const q = TAU * (star.start + (still ? 0 : now / star.period));
    const [u, v] = [star.rx * Math.cos(q), star.ry * Math.sin(q)];
    return {
      x: u * Math.cos(star.tilt) - v * Math.sin(star.tilt),
      y: u * Math.sin(star.tilt) + v * Math.cos(star.tilt),
      near: Math.sin(q),
    };
  });
}

/** Paint the stars around a body of radius `body` px (her swell included). */
export function paintStars(
  ctx: CanvasRenderingContext2D,
  g: Geometry,
  look: Look,
  palette: Palette,
  body: number,
  now: number,
  still = false,
): void {
  const tones = tonesOf(palette, look.lines);
  starsAt(now, still).forEach((at, i) => {
    const star = STARS[i];
    if (!star) return;
    const [x, y] = [at.x * g.R, at.y * g.R];
    // Near the turn of its orbit it fades from one side to the other; behind her it is hidden.
    const front = clamp01(0.5 + 12 * at.near);
    const clear = clamp01((Math.hypot(x, y) - body) / 2 + 0.5);
    const alpha = (0.68 + 0.32 * at.near) * (front + (1 - front) * clear) * look.brightness;
    if (alpha < 0.01) return;
    const tone = tones[star.tone];
    for (const [radius, strength] of [
      [star.r * 2.6, 0.22],
      [star.r, 1],
    ] as const) {
      ctx.globalAlpha = clamp01(alpha * strength);
      ctx.fillStyle = ink(tone);
      ctx.beginPath();
      ctx.arc(g.cx + x, g.cy + y, radius, 0, TAU);
      ctx.fill();
    }
  });
  ctx.globalAlpha = 1;
}

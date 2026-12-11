/**
 * Turn her body, a look and a frame of sound into projected dots and links, paint them on a canvas,
 * and digest them for snapshots (ADR 0570). The model is plain numbers, so its digest is the same on
 * every OS.
 */
import { basisFor, type Link, type Mesh, SHELLS } from "./mesh";
import { ink, type Palette, tonesOf } from "./palette";
import type { Look } from "./states";
import { QUIET, type Sound } from "./swell";

export interface Geometry {
  width: number;
  height: number;
  cx: number;
  cy: number;
  R: number;
}

/** The 520×560 reference body drawn at 128×138. */
export const BODY: Geometry = { width: 128, height: 138, cx: 64, cy: 67, R: (200 * 128) / 520 };

/** Dot sizes are given for a sphere of this radius (mesh.ts). */
const DRAWN_AT = 102;
/** A thread shows while its ends are within this much of R times its reach. */
const THREAD_FADE = 22 / DRAWN_AT;
/** The ground and the limb end this far outside the outer shell, as a share of R. */
const LIMB = 1 + 3 / DRAWN_AT;

/** A smaller sphere keeps its dots larger than to scale, so each still reads. */
export const dotScale = (g: Geometry) => Math.max(0.62, Math.sqrt(g.R / DRAWN_AT));

export interface FrameModel {
  dots: { x: number; y: number; r: number; alpha: number; gold: boolean }[];
  links: { x1: number; y1: number; x2: number; y2: number; alpha: number }[];
  /** The gold face of the middle shell. */
  face: { pts: [number, number, number, number, number, number]; alpha: number };
  /**
   * The opaque disc under her dots: her body hides whatever UI sits behind it. It swells with her,
   * so no dot is ever drawn over the desk.
   */
  ground: { x: number; y: number; r: number };
  /** How strongly her limb is lit (1 = at rest). */
  limb: number;
  /** The glow of her core, from the centre out. */
  glow: { r: number; alpha: number };
}

export interface FrameInput {
  mesh: Mesh;
  look: Look;
  geometry: Geometry;
  /** How far the outer shell has turned, radians. */
  spin: number;
  /** What the sound does to her; quiet when left out. */
  sound?: Sound;
  /** Her core's glow: its size and its opacity (1 = at rest). */
  core?: { scale: number; opacity: number };
  /** The clock the outer dots twinkle by, in ms. */
  now?: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export function frameModel(input: FrameInput): FrameModel {
  const { mesh, look, geometry: g } = input;
  const sound = input.sound ?? QUIET;
  const core = input.core ?? { scale: 1, opacity: 1 };
  const [right, up, eye] = basisFor(look.view);
  const size = dotScale(g);
  const seconds = (input.now ?? 0) / 1000;
  const at = mesh.dots.map((d) => {
    const swell = sound.scale[d.shell] ?? 1;
    const a = d.th + input.spin * (SHELLS[d.shell]?.turn ?? 1);
    const x = d.rho * Math.cos(a) * swell;
    const y = d.h * swell;
    const z = d.rho * Math.sin(a) * swell;
    return {
      x: g.cx + (x * right[0] + y * right[1] + z * right[2]) * g.R,
      y: g.cy - (x * up[0] + y * up[1] + z * up[2]) * g.R,
      // How near the eye it is, in R: the far side is dimmer and smaller.
      d: x * eye[0] + y * eye[1] + z * eye[2],
    };
  });
  const none = { x: g.cx, y: g.cy, d: 0 };
  const dots = mesh.dots.map((d, i) => {
    const p = at[i] ?? none;
    let alpha = d.alpha * clamp(0.56 + 0.5 * p.d, 0.1, 1);
    let r = d.size * size * (0.82 + 0.28 * p.d);
    if (d.shell === 0) {
      // The outer shell twinkles with a voice: the person's as it arrives, hers as it leaves.
      const twinkle = 0.5 + 0.5 * Math.sin(seconds * 9 + d.tw);
      alpha *= 1 + (0.9 * sound.hear + 0.5 * sound.say[0]) * twinkle;
      r *= 1 + 0.35 * (sound.hear + sound.say[0]) * twinkle;
    } else {
      const say = sound.say[d.shell] ?? 0;
      alpha *= 1 + 0.5 * say;
      r *= 1 + 0.25 * say;
    }
    return { x: p.x, y: p.y, r, alpha: Math.min(1, alpha * look.brightness), gold: d.gold };
  });
  const lift = (1 + 0.6 * sound.say[1]) * look.brightness;
  const reach = 1.7 + 1.5 * look.mull + 1.1 * sound.say[1];
  const join = (l: Link, thread: boolean): FrameModel["links"] => {
    const a = at[l.a] ?? none;
    const b = at[l.b] ?? none;
    let alpha = l.w * clamp(0.5 + 0.25 * (a.d + b.d), 0.07, 1) * lift;
    if (thread) {
      const far = Math.hypot(b.x - a.x, b.y - a.y, (b.d - a.d) * g.R) / (THREAD_FADE * g.R);
      alpha *= clamp(reach - far, 0, 1);
    }
    return alpha < 0.01 ? [] : [{ x1: a.x, y1: a.y, x2: b.x, y2: b.y, alpha: Math.min(1, alpha) }];
  };
  const [fa, fb, fc] = mesh.face.map((i) => at[i] ?? none) as [
    typeof none,
    typeof none,
    typeof none,
  ];
  const outer = sound.scale[0];
  const room = Math.min(g.cx, g.width - g.cx, g.cy, g.height - g.cy) - 1;
  return {
    dots,
    links: [
      ...mesh.links.flatMap((l) => join(l, false)),
      ...mesh.threads.flatMap((l) => join(l, true)),
    ],
    face: {
      pts: [fa.x, fa.y, fb.x, fb.y, fc.x, fc.y],
      alpha: clamp(0.55 + (0.5 * (fa.d + fb.d + fc.d)) / 3, 0.12, 1) * Math.min(1, look.brightness),
    },
    ground: { x: g.cx, y: g.cy, r: g.R * LIMB * outer },
    limb: (1 + 1.2 * sound.say[0] + 0.9 * sound.hear) * look.brightness,
    glow: {
      r: Math.min(
        room,
        1.255 * g.R * outer * core.scale * (1 + 0.16 * sound.say[2] + 0.05 * sound.hearIn),
      ),
      alpha: Math.min(
        1,
        (0.5 * core.opacity + 0.3 * sound.say[2] + 0.12 * sound.hearIn) * look.brightness,
      ),
    },
  };
}

export function paint(
  ctx: CanvasRenderingContext2D,
  model: FrameModel,
  look: Look,
  palette: Palette,
  g: Geometry,
): void {
  ctx.clearRect(0, 0, g.width, g.height);
  const tones = tonesOf(palette, look.lines);
  const { x, y, r } = model.ground;
  const disc = (radius: number) => {
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0, radius), 0, 2 * Math.PI);
    ctx.fill();
  };
  // Her body is opaque: the ground first, under the glow and every dot. The UI behind her never
  // shows through.
  if (palette.ground && r > 0) {
    ctx.globalAlpha = 1;
    ctx.fillStyle = palette.ground;
    disc(r);
  }
  ctx.globalAlpha = 1;
  if (model.glow.r > 0 && model.glow.alpha > 0) {
    const glow = ctx.createRadialGradient(x, y, 0, x, y, model.glow.r);
    glow.addColorStop(0, ink(tones.line, model.glow.alpha));
    glow.addColorStop(0.5, ink(tones.line, model.glow.alpha * 0.24));
    glow.addColorStop(1, ink(tones.line, 0));
    ctx.fillStyle = glow;
    disc(model.glow.r);
  }
  if (r > 0) {
    const limb = ctx.createRadialGradient(x, y, r * 0.62, x, y, r);
    limb.addColorStop(0, ink(tones.line, 0));
    limb.addColorStop(0.8, ink(tones.line, Math.min(0.3, 0.07 * model.limb)));
    limb.addColorStop(0.96, ink(tones.line, Math.min(0.5, 0.15 * model.limb)));
    limb.addColorStop(1, ink(tones.line, 0));
    ctx.fillStyle = limb;
    disc(r);
  }
  ctx.lineWidth = Math.max(0.5, 0.55 * dotScale(g));
  ctx.lineCap = "round";
  ctx.strokeStyle = ink(tones.line);
  for (const l of model.links) {
    ctx.globalAlpha = l.alpha;
    ctx.beginPath();
    ctx.moveTo(l.x1, l.y1);
    ctx.lineTo(l.x2, l.y2);
    ctx.stroke();
  }
  const [x0, y0, x1, y1, x2, y2] = model.face.pts;
  const face = ctx.createLinearGradient(
    Math.min(x0, x1, x2),
    Math.min(y0, y1, y2),
    Math.max(x0, x1, x2),
    Math.max(y0, y1, y2),
  );
  face.addColorStop(0, palette.goldLight || ink(tones.line));
  face.addColorStop(1, palette.goldDeep || ink(tones.line));
  ctx.globalAlpha = model.face.alpha;
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.closePath();
  ctx.fill();
  const [plain, gold] = [ink(tones.dot), ink(tones.goldDot)];
  for (const d of model.dots) {
    ctx.globalAlpha = d.alpha;
    ctx.fillStyle = d.gold ? gold : plain;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, 2 * Math.PI);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** A short, OS-independent fingerprint of a frame: counts plus an FNV-1a hash of rounded numbers. */
export function digest(model: FrameModel): string {
  let h = 0x811c9dc5;
  const mix = (n: number) => {
    h ^= n & 0xffff;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  for (const d of model.dots) {
    mix(Math.round(d.x * 2));
    mix(Math.round(d.y * 2));
    mix(Math.round(d.alpha * 50));
  }
  for (const l of model.links) mix(Math.round(l.alpha * 50));
  for (const p of model.face.pts) mix(Math.round(p * 2));
  mix(Math.round(model.ground.r * 2));
  mix(Math.round(model.glow.alpha * 50));
  return `dots=${model.dots.length} links=${model.links.length} h=${h.toString(16)}`;
}

/** A dark, faceted octahedron. The broad silver facet points upper left before its orbital turn. */
export function paintMoon(ctx: CanvasRenderingContext2D, size: number, palette: Palette): void {
  const top = [-0.07, -0.48],
    left = [-0.42, 0.04],
    ridge = [0.035, 0.01],
    right = [0.34, -0.035],
    tip = [0.07, 0.5];
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.scale(size, size);
  const face = (points: number[][], light: string, dark: string) => {
    ctx.beginPath();
    for (const [i, p] of points.entries()) {
      if (i === 0) ctx.moveTo(p[0] ?? 0, p[1] ?? 0);
      else ctx.lineTo(p[0] ?? 0, p[1] ?? 0);
    }
    ctx.closePath();
    const g = ctx.createLinearGradient(-0.23, -0.36, 0.19, 0.33);
    g.addColorStop(0, light);
    g.addColorStop(1, dark);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = palette.shade;
    ctx.lineWidth = 0.022;
    ctx.stroke();
  };
  face([top, right, ridge], palette.moonLit, palette.moonDark);
  face([ridge, right, tip], palette.moonDark, palette.moonDark);
  face([left, ridge, tip], palette.moonLit, palette.moonDark);
  face([top, left, ridge], palette.white, palette.shade);
  ctx.restore();
}

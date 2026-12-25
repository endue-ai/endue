import { describe, expect, test } from "vitest";
import { BODY, digest, frameModel, paint } from "./draw";
import { DENSITIES, generateMesh, position, SHELLS } from "./mesh";
import type { Palette } from "./palette";
import { ERIS_STATES, LOOKS } from "./states";
import { QUIET, type Sound } from "./swell";

const balanced = () => generateMesh(DENSITIES.balanced);
const model = (state: (typeof ERIS_STATES)[number], sound?: Sound) =>
  frameModel({ mesh: balanced(), look: LOOKS[state], geometry: BODY, spin: 0, sound });
const far = (p: readonly number[]) => Math.hypot(p[0] ?? 0, p[1] ?? 0, p[2] ?? 0);

describe("the Eris body", () => {
  test("three shells of dots, one inside the other, as many as the density asks for", () => {
    const mesh = balanced();
    const { outer, middle, inner } = DENSITIES.balanced;
    expect(mesh.dots.map((d) => d.shell).filter((s) => s === 0)).toHaveLength(outer);
    expect(mesh.dots.map((d) => d.shell).filter((s) => s === 1)).toHaveLength(middle);
    expect(mesh.dots.map((d) => d.shell).filter((s) => s === 2)).toHaveLength(inner);
    for (const d of mesh.dots) {
      const shell = SHELLS[d.shell];
      expect(far(position(d)) / (shell?.radius ?? 1)).toBeCloseTo(1, 1);
    }
  });

  test("no two dots of a shell crowd each other", () => {
    const mesh = balanced();
    const outer = mesh.dots.filter((d) => d.shell === 0).map((d) => position(d));
    let least = Number.POSITIVE_INFINITY;
    for (let i = 0; i < outer.length; i++) {
      for (let j = i + 1; j < outer.length; j++) {
        const [a, b] = [outer[i] ?? [], outer[j] ?? []];
        least = Math.min(least, far([0, 1, 2].map((k) => (a[k] ?? 0) - (b[k] ?? 0))));
      }
    }
    // An even spacing of 250 dots is 0.22 of R: none is nearer than two thirds of that.
    expect(least).toBeGreaterThan(0.14);
  });

  test("the outer shell is dots alone; the inner two are meshed, and threads join them", () => {
    const mesh = balanced();
    const shellOf = (i: number) => mesh.dots[i]?.shell;
    expect(mesh.links.length).toBeGreaterThan(100);
    for (const l of mesh.links) {
      expect(shellOf(l.a)).not.toBe(0);
      expect(shellOf(l.a)).toBe(shellOf(l.b));
    }
    const joins = new Map<number, number>();
    for (const l of mesh.links) {
      for (const i of [l.a, l.b]) joins.set(i, (joins.get(i) ?? 0) + 1);
    }
    expect(Math.max(...joins.values())).toBeLessThanOrEqual(3);
    expect(mesh.threads.length).toBeGreaterThan(20);
    for (const l of mesh.threads) expect([shellOf(l.a), shellOf(l.b)]).toEqual([1, 2]);
  });

  test("one face of the middle shell is gold", () => {
    const mesh = balanced();
    expect(new Set(mesh.face).size).toBe(3);
    for (const i of mesh.face) expect(mesh.dots[i]?.shell).toBe(1);
  });

  test("it is deterministic: the same density gives the same body", () => {
    expect(balanced()).toEqual(balanced());
    expect(digest(model("idle"))).toBe(digest(model("idle")));
  });

  test("densities give increasing dot counts", () => {
    const count = (d: keyof typeof DENSITIES) => generateMesh(DENSITIES[d]).dots.length;
    expect(count("airy")).toBeLessThan(count("balanced"));
    expect(count("balanced")).toBeLessThan(count("dense"));
  });

  test("every state draws a different frame of the same body", () => {
    const digests = ERIS_STATES.map((s) => digest(model(s)));
    expect(new Set(digests).size).toBe(ERIS_STATES.length);
  });

  test("both alerts preserve the resting silhouette", () => {
    const places = (s: (typeof ERIS_STATES)[number]) => model(s).dots.map((d) => [d.x, d.y]);
    expect(places("heads-up")).toEqual(places("idle"));
    expect(places("oops")).toEqual(places("idle"));
  });

  test("the far side is dimmer and smaller, and every dot stays on her body", () => {
    const frame = model("idle");
    for (const d of frame.dots) {
      expect(Math.hypot(d.x - BODY.cx, d.y - BODY.cy)).toBeLessThanOrEqual(frame.ground.r);
      expect(d.alpha).toBeGreaterThan(0);
      expect(d.alpha).toBeLessThanOrEqual(1);
    }
    const sizes = frame.dots.map((d) => d.r);
    expect(Math.min(...sizes)).toBeGreaterThan(0.2);
    expect(Math.max(...sizes)).toBeLessThan(2.5);
  });

  test("a voice swells her: the shells grow, the ground with them, and the canvas still holds her", () => {
    const loud: Sound = { scale: [1.18, 1.2, 1.3], say: [0.6, 0.7, 0.8], hear: 0, hearIn: 0 };
    const [rest, sung] = [model("idle"), model("idle", loud)];
    expect([rest.ground.x, rest.ground.y]).toEqual([BODY.cx, BODY.cy]);
    expect(rest.ground.r).toBeCloseTo((BODY.R * 105) / 102);
    expect(sung.ground.r).toBeCloseTo(rest.ground.r * 1.18);
    expect(sung.ground.r).toBeLessThan(BODY.cx);
    expect(sung.glow.alpha).toBeGreaterThan(rest.glow.alpha);
    expect(sung.glow.r).toBeLessThan(BODY.cx);
    expect(model("idle", QUIET)).toEqual(rest);
  });

  test("her threads reach further while she thinks", () => {
    const mesh = balanced();
    const threads = (state: "idle" | "thinking") =>
      frameModel({
        mesh,
        look: { ...LOOKS.idle, mull: LOOKS[state].mull },
        geometry: BODY,
        spin: 0,
      }).links.length - mesh.links.length;
    expect(threads("thinking")).toBeGreaterThan(threads("idle"));
  });

  test("her body is opaque: the ground fills the disc first, under the glow and every dot", () => {
    const fills: { style: unknown; alpha: number }[] = [];
    const gradient = { addColorStop: () => {} };
    const ctx = new Proxy(
      { globalAlpha: 1, fillStyle: "" as unknown },
      {
        get(target, key) {
          if (key === "fill")
            return () => fills.push({ style: target.fillStyle, alpha: target.globalAlpha });
          if (key === "createLinearGradient" || key === "createRadialGradient")
            return () => gradient;
          if (key in target) return target[key as keyof typeof target];
          return () => {};
        },
        set(target, key, value) {
          (target as Record<string | symbol, unknown>)[key] = value;
          return true;
        },
      },
    ) as unknown as CanvasRenderingContext2D;
    const palette = { gold: "#e8c98a", text: "#f3f1ec", ground: "#141416" } as Palette;
    paint(ctx, model("idle"), LOOKS.idle, palette, BODY);
    expect(fills[0]).toEqual({ style: "#141416", alpha: 1 });
    expect(fills.filter((f) => f.style === "#141416")).toHaveLength(1);
    // After the ground: the glow and the limb, the gold face, then one fill a dot.
    expect(fills.length).toBe(1 + 2 + 1 + balanced().dots.length);
  });
});

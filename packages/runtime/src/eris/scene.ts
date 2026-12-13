/** The desk and standalone figure share the same body, cloud, animation clock and depth ordering. */
import { h } from "../shell/dom";
import { CLOUD, Cloud, cloudLevels, paintCloud } from "./cloud";
import { BODY, digest, type FrameModel, frameModel, paint, paintMoon } from "./draw";
import { shapeThread, threadOf } from "./errand-thread";
import { DENSITIES, type DensityName, generateMesh, type Mesh } from "./mesh";
import type { Leg } from "./moon-flow";
import { Messages } from "./moon-message";
import { readPalette } from "./palette";
import { Dysnomia, Slots, stationPose } from "./satellites";
import { paintStars } from "./stars";
import { coreBreath, type ErisState, floatOffset, type Look, LookTween } from "./states";
import { Swell } from "./swell";
import type { RingFrame } from "./voice";

/**
 * A sub-agent's moon: its id, and its face, made once when the moon first shows. `look` names the
 * face; a moon whose look changes (its picture came) is made again.
 */
export interface MoonFace {
  readonly id: string;
  readonly look?: string;
  /** What passes between her and it now (`moon-flow.ts`); none draws no thread. */
  readonly leg?: Leg;
  /** How long it has been on that leg, in ms: where the message on the thread is. */
  readonly legMs?: number;
  /** The view that opens its window (`shell/agent-ref.ts`). */
  readonly view?: string;
  /**
   * Where its floating profile or window on screen meets the thread, in her box's coordinates
   * (`moon-windows.ts`): the thread goes there and no face shows beside her.
   */
  readonly window?: { x: number; y: number };
  face(): Element;
}

/** How far out from her centre a thread to a sub-agent starts, and short of its face it ends. */
const LIMB = BODY.R + 4;
const FACE_GAP = 14;
/** How far a thread to an agent lifts, of an errand's: a gentle curve, not a throw. */
const BEND = 0.45;

/**
 * Her body and what is around it. `resolution` draws the canvases that many times finer, for a page
 * that shows her larger than her box (the first run's, standalone.ts); `colorsFrom` is the element
 * whose tokens she reads (the document's root by default).
 */
export function createScene(
  initial: ErisState,
  start: number,
  resolution = 1,
  colorsFrom: () => Element = () => document.documentElement,
) {
  const pixelRatio = Math.min(3, window.devicePixelRatio || 1) * resolution;
  const canvas = h("canvas", {
    class: "eris-mesh",
    width: Math.round(BODY.width * pixelRatio),
    height: Math.round(BODY.height * pixelRatio),
  });
  const ctx = canvas.getContext("2d");
  // Her voice cloud and her stars, on a canvas of their own around her body and above it: it
  // reaches past her box, takes no pointer, and what is under it stays in use.
  const around = h("canvas", {
    class: "eris-cloud",
    width: Math.round(CLOUD.width * pixelRatio),
    height: Math.round(CLOUD.height * pixelRatio),
  });
  const sky = around.getContext("2d");
  if (pixelRatio !== 1) {
    ctx?.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    sky?.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  }
  const halo = h("span", { class: "eris-halo" });
  const body = h("div", { class: "eris-body" }, halo, canvas, around);
  const meshes = new Map<DensityName, Mesh>();
  const fleet = new Slots();
  const dysnomia = new Dysnomia();
  const tween = new LookTween(initial);
  const swell = new Swell();
  const cloud = new Cloud();
  let colors = readPalette(colorsFrom());
  let painted: { model: FrameModel; look: Look; now: number; still: boolean } | undefined;
  let spin = 0;
  let last = start;
  /** Her body, then what is around it: the cloud as it stands, and her stars. */
  function draw() {
    if (!painted || !colors.gold) return;
    const { model, look, now, still } = painted;
    if (ctx) paint(ctx, model, look, colors, BODY);
    if (!sky) return;
    paintCloud(sky, cloud, look, colors, CLOUD);
    paintStars(sky, CLOUD, look, colors, model.ground.r, now, still);
  }

  function moon(size: number) {
    const pixels = Math.ceil(size * pixelRatio);
    const face = h("canvas", { class: "eris-moon", width: pixels, height: pixels });
    const box = h("span", { class: "eris-moon-box", "aria-hidden": "true" }, face);
    box.style.width = box.style.height = `${size}px`;
    body.append(box);
    const brush = face.getContext("2d");
    const redraw = () => {
      if (colors.gold && brush) paintMoon(brush, pixels, colors);
    };
    redraw();
    return { box, redraw };
  }
  const primary = moon(18);
  /** A sub-agent's moon: its face in a box, upright (fleet.css). */
  function faceMoon(m: MoonFace) {
    const box = h(
      "span",
      { class: "eris-moon-box eris-moon-face", "aria-hidden": "true" },
      m.face(),
    );
    box.dataset.helper = m.id;
    if (m.look) box.dataset.look = m.look;
    body.append(box);
    return box;
  }
  const helpers = new Map<string, HTMLElement>();
  const threads = new Map<string, SVGSVGElement>();
  const messages = new Messages(body);
  /**
   * The thread from her limb toward `p` (from her centre), its marks running the way `leg` goes:
   * to `gap` short of `p`; the message on it, `ms` into the leg.
   */
  function lay(
    id: string,
    p: { x: number; y: number },
    leg: Leg,
    gap: number,
    ms: number,
    reduced: boolean,
  ) {
    const d = Math.hypot(p.x, p.y) || 1;
    const at = (r: number) => ({ x: BODY.cx + (p.x * r) / d, y: BODY.cy + (p.y * r) / d });
    const from = at(LIMB);
    const to = at(Math.max(LIMB, d - gap));
    let thread = threads.get(id);
    if (!thread) {
      thread = threadOf(body.ownerDocument, from, to, BEND);
      thread.classList.add("eris-moon-thread");
      // Under her body (`.eris-mesh`, eris.css), so it starts at her limb.
      thread.style.zIndex = "99";
      body.append(thread);
      threads.set(id, thread);
    } else shapeThread(thread, from, to, BEND);
    if (thread.dataset.leg !== leg) thread.dataset.leg = leg;
    messages.carry(id, from, to, leg, ms, BEND, reduced);
  }
  /** Dysnomia turns her lit side to the orb; a face is only carried round, so it stays upright. */
  function place(box: HTMLElement, p: ReturnType<typeof stationPose>, upright = false) {
    box.style.left = `${(BODY.cx + p.x).toFixed(2)}px`;
    box.style.top = `${(BODY.cy + p.y).toFixed(2)}px`;
    box.style.zIndex = String(100 + Math.round(p.z * 0.9));
    box.style.opacity = p.z < 0 ? ".70" : "1";
    const turn = upright ? "" : ` rotate(${(Math.atan2(p.y, p.x) - Math.PI / 4).toFixed(3)}rad)`;
    box.style.transform = `translate(-50%, -50%)${turn} scale(${p.scale.toFixed(3)})`;
  }
  function restyle() {
    colors = readPalette(colorsFrom());
    primary.redraw();
    draw();
  }
  function update(
    state: ErisState,
    density: DensityName,
    rings: RingFrame,
    now: number,
    reduced: boolean,
    moons: readonly MoonFace[] = [],
  ) {
    const { look, breath, tremor } = tween.at(state, now, reduced);
    const elapsed = Math.min(100, Math.max(0, now - last));
    if (!reduced) spin += (look.spin * elapsed) / 1000;
    last = now;
    let mesh = meshes.get(density);
    if (!mesh) {
      mesh = generateMesh(DENSITIES[density]);
      meshes.set(density, mesh);
    }
    const sound = swell.update(rings, look.mull, now, reduced);
    const model = frameModel({
      mesh,
      look,
      geometry: BODY,
      spin,
      sound,
      core: {
        scale: look.core.scale * rings.core,
        opacity: look.core.opacity * (reduced ? 1 : 1 + (coreBreath(now) - 1) * breath),
      },
      now: reduced ? 0 : now,
    });
    cloud.update(elapsed, rings.cloud, look, reduced);
    if (!colors.gold) {
      colors = readPalette(colorsFrom());
      primary.redraw();
    }
    painted = { model, look, now, still: reduced };
    draw();
    canvas.dataset.mesh = digest(model);
    canvas.dataset.voice = rings.mode;
    canvas.dataset.rings = rings.disp.map((d) => (d * 100).toFixed(2)).join(" ");
    around.dataset.cloud = cloudLevels(rings.cloud);
    const bob = reduced ? 0 : floatOffset(now).body * (rings.mode === "idle" ? 0.45 : 0.22);
    body.style.transform = `translate(${tremor.toFixed(2)}px, ${bob.toFixed(2)}px)`;
    halo.hidden = !look.halo;
    place(primary.box, dysnomia.at(state === "thinking", now, reduced));
    const wanted = new Map(moons.map((m) => [m.id, m]));
    for (const [id, box] of helpers) {
      const want = wanted.get(id);
      if (want && !want.window && want.look === box.dataset.look) continue;
      box.remove();
      helpers.delete(id);
    }
    for (const [id, thread] of threads) {
      if (wanted.get(id)?.leg) continue;
      thread.remove();
      threads.delete(id);
    }
    messages.keep(new Set(moons.filter((m) => m.leg).map((m) => m.id)));
    for (const run of fleet.update([...wanted.keys()], now)) {
      const want = wanted.get(run.id);
      // An agent already on screen: the thread goes to it, and no face shows beside her.
      if (want?.window && want.leg) {
        const w = want.window;
        const ms = want.legMs ?? 0;
        lay(run.id, { x: w.x - BODY.cx, y: w.y - BODY.cy }, want.leg, 0, ms, reduced);
        continue;
      }
      let box = helpers.get(run.id);
      if (!box && want) {
        box = faceMoon(want);
        helpers.set(run.id, box);
      }
      if (!box) continue;
      const pose = stationPose(run, now, reduced);
      place(box, pose, true);
      if (want?.leg) {
        if (box.dataset.leg !== want.leg) box.dataset.leg = want.leg;
        lay(run.id, pose, want.leg, FACE_GAP, want.legMs ?? 0, reduced);
      } else if (box.dataset.leg) delete box.dataset.leg;
    }
  }
  return { body, restyle, update };
}

/** The desk and standalone figure share the same material, animation clock and depth ordering. */
import { h } from "../shell/dom";
import { BODY, digest, type FrameModel, frameModel, type Palette, paint, paintMoon } from "./draw";
import { basisFor, DENSITIES, type DensityName, generateMesh, type Mesh, VIEW_IDLE } from "./mesh";
import { Dysnomia, helperPose, Slots } from "./satellites";
import { coreBreath, type ErisState, floatOffset, type Look, LookTween } from "./states";
import type { RingFrame } from "./voice";

/**
 * A sub-agent's moon: its id, and its face, made once when the moon first shows. `look` names the
 * face; a moon whose look changes (its picture came) is made again.
 */
export interface MoonFace {
  readonly id: string;
  readonly look?: string;
  face(): Element;
}

function palette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const token = (key: string) => css.getPropertyValue(`--desk-${key}`).trim();
  return {
    frost: token("eris-frost"),
    white: token("eris-white"),
    shade: token("eris-shade"),
    ground: token("background"),
    moonDark: token("eris-moon-dark"),
    moonLit: token("eris-moon-lit"),
    warning: token("warning"),
    danger: token("danger"),
  };
}

export function createScene(initial: ErisState, start: number) {
  const pixelRatio = Math.min(3, window.devicePixelRatio || 1);
  const canvas = h("canvas", {
    class: "eris-mesh",
    width: Math.round(BODY.width * pixelRatio),
    height: Math.round(BODY.height * pixelRatio),
  });
  const ctx = canvas.getContext("2d");
  if (pixelRatio !== 1) ctx?.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  const core = h("span", { class: "eris-core" });
  const halo = h("span", { class: "eris-halo" });
  const body = h("div", { class: "eris-body" }, halo, canvas, core);
  const meshes = new Map<DensityName, Mesh>();
  const fleet = new Slots();
  const dysnomia = new Dysnomia();
  const tween = new LookTween(initial);
  let colors = palette();
  let painted: { model: FrameModel; look: Look } | undefined;
  let spin = 0;
  let last = start;

  function moon(size: number) {
    const pixels = Math.ceil(size * pixelRatio);
    const face = h("canvas", { class: "eris-moon", width: pixels, height: pixels });
    const box = h("span", { class: "eris-moon-box", "aria-hidden": "true" }, face);
    box.style.width = box.style.height = `${size}px`;
    body.append(box);
    const brush = face.getContext("2d");
    const redraw = () => {
      if (colors.frost && brush) paintMoon(brush, pixels, colors);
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
  /** Dysnomia turns her lit side to the orb; a face is only carried round, so it stays upright. */
  function place(box: HTMLElement, p: ReturnType<typeof helperPose>, upright = false) {
    box.style.left = `${(BODY.cx + p.x).toFixed(2)}px`;
    box.style.top = `${(BODY.cy + p.y).toFixed(2)}px`;
    box.style.zIndex = String(100 + Math.round(p.z * 0.9));
    box.style.opacity = p.z < 0 ? ".70" : "1";
    const turn = upright ? "" : ` rotate(${(Math.atan2(p.y, p.x) - Math.PI / 4).toFixed(3)}rad)`;
    box.style.transform = `translate(-50%, -50%)${turn} scale(${p.scale.toFixed(3)})`;
  }
  function restyle() {
    colors = palette();
    primary.redraw();
    if (ctx && colors.frost && painted) paint(ctx, painted.model, painted.look, colors, BODY);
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
    if (!reduced) spin += (look.spin * Math.min(100, Math.max(0, now - last))) / 1000;
    last = now;
    let topology = meshes.get(density);
    if (!topology) {
      topology = generateMesh({ ...DENSITIES[density], view: VIEW_IDLE });
      meshes.set(density, topology);
    }
    const mesh = { ...topology, basis: basisFor(look.view) };
    const model = frameModel({
      mesh,
      look,
      geometry: BODY,
      spin,
      disp: rings.disp,
      glow: rings.glow,
    });
    if (!colors.frost) restyle();
    painted = { model, look };
    if (ctx && colors.frost) paint(ctx, model, look, colors, BODY);
    canvas.dataset.mesh = digest(model);
    canvas.dataset.voice = rings.mode;
    canvas.dataset.rings = rings.disp.map((d) => (d * 100).toFixed(2)).join(" ");
    const bob = reduced ? 0 : floatOffset(now).body * (rings.mode === "idle" ? 0.45 : 0.22);
    body.style.transform = `translate(${tremor.toFixed(2)}px, ${bob.toFixed(2)}px)`;
    core.style.opacity = (
      look.core.opacity * (reduced ? 1 : 1 + (coreBreath(now) - 1) * breath)
    ).toFixed(3);
    core.style.transform = `translate(-50%, -50%) scale(${(look.core.scale * rings.core).toFixed(3)})`;
    halo.hidden = !look.halo;
    place(primary.box, dysnomia.at(state === "thinking", now, reduced));
    const wanted = new Map(moons.map((m) => [m.id, m]));
    for (const [id, box] of helpers) {
      const want = wanted.get(id);
      if (want && want.look === box.dataset.look) continue;
      box.remove();
      helpers.delete(id);
    }
    for (const run of fleet.update([...wanted.keys()], now)) {
      const want = wanted.get(run.id);
      let box = helpers.get(run.id);
      if (!box && want) {
        box = faceMoon(want);
        helpers.set(run.id, box);
      }
      if (box) place(box, helperPose(run, now, reduced), true);
    }
  }
  return { body, restyle, update };
}

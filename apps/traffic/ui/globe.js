// The globe in the window: the scene of what the view holds, drawn when it changes or moves; turned by
// hand and keys; a click on a place chooses its destination, one in a country filters to it, and one
// while here is being picked sets here. Follow turns to each New destination, but not under reduced
// motion. About says which way it is drawn.
import { drawingFor } from "./draw.js";
import { createFrames } from "./frames.js";
import { attachInput } from "./input.js";
import { countryAt } from "./outline.js";
import { buildScene } from "./scene.js";
import { spotOf } from "./view.js";

/** How long Follow takes to turn to a New destination. */
const TURN_MS = 800;
/** How near a click must be to a place to pick it, in CSS pixels. */
const NEAR = 10;

/**
 * @param {{
 *   doc: Document,
 *   view: import("./view.js").View,
 *   home: ReturnType<typeof import("./home.js").mountHome>,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   graphics: import("./draw.js").Graphics,
 *   frame: (draw: () => void) => unknown,
 *   clock: Pick<import("./sampler.js").Clock, "now">,
 *   page: import("./sampler.js").Page,
 *   reduced: () => boolean,
 *   outline: () => import("./outline.js").Outline,
 *   chose: (row: import("./view.js").Row) => void,
 * }} deps `chose` is called with the destination a click on the globe picked
 */
export function mountGlobe({
  doc,
  view,
  home,
  say,
  graphics,
  frame,
  clock,
  page,
  reduced,
  outline,
  chose,
}) {
  const find = (/** @type {string} */ selector) =>
    /** @type {HTMLElement} */ (doc.querySelector(selector));
  const [box, follow] = [find("#globe-box"), /** @type {HTMLButtonElement} */ (find("#follow"))];
  const here = home.value();
  /** @type {import("./geo.js").View} */
  const look = { lon: here?.lon ?? 10, lat: here?.lat ?? 25, zoom: 1 };
  /** @type {import("./draw.js").Drawing | undefined} */
  let drawing;
  /** @type {import("./view.js").Row[]} */
  let rows = [];
  let [drawn, picking, following] = ["", false, false];
  /** A turn under way. @type {{ from: [number, number], to: [number, number], start: number } | null} */
  let turning = null;
  const rung = new Set();
  let stats = { steps: 0, vertices: 0, frames: 0 };

  /** @param {number} now */
  const sceneAt = (now) =>
    buildScene({
      ...{
        rows,
        home: home.value(),
        view: look,
        now,
        reduced: reduced(),
        live: view.state.at === null,
      },
      ...{
        chosen: view.state.selected,
        lit: view.state.lit,
        rings: view.rings(),
        letters: say.letters,
      },
    });

  function draw() {
    const now = clock.now();
    if (turning) {
      const t = Math.min(1, (now - turning.start) / TURN_MS);
      const ease = t * t * (3 - 2 * t);
      look.lon = turning.from[0] + (turning.to[0] - turning.from[0]) * ease;
      look.lat = turning.from[1] + (turning.to[1] - turning.from[1]) * ease;
      if (t >= 1) turning = null;
    }
    const scene = sceneAt(now);
    drawn = `${scene.key}\n${look.lon},${look.lat},${look.zoom}`;
    if (drawing)
      stats = { ...drawing.frame(scene, look, outline(), now), frames: stats.frames + 1 };
    return { animating: scene.animating || turning !== null };
  }

  const frames = createFrames({ frame, hidden: page.hidden, draw });
  page.onChange(() => frames.shown());

  /** Ask for a frame only when what would be drawn is not what was. */
  function changed() {
    const scene = sceneAt(clock.now());
    const key = `${scene.key}\n${look.lon},${look.lat},${look.zoom}`;
    if (key !== drawn || scene.animating || turning) frames.want();
  }

  /** Turn to a New destination, when Follow is on. */
  function followNew() {
    for (const { id } of view.rings()) {
      if (rung.has(id)) continue;
      rung.add(id);
      const point = rows.find((row) => row.id === id)?.point;
      if (!following || reduced() || !point) continue;
      turning = { from: [look.lon, look.lat], to: [point.lon, point.lat], start: clock.now() };
    }
  }

  /** A click on the globe, at a point of the box. */
  function pick(/** @type {number} */ x, /** @type {number} */ y) {
    if (!drawing || drawing.mode === "none") return;
    const at = drawing.projection(look);
    if (picking) {
      const where = at.pick(x, y);
      if (!where) return;
      picking = false;
      box.classList.remove("is-picking");
      return home.pickAt(where.lon, where.lat);
    }
    const scene = sceneAt(clock.now());
    let best;
    let near = NEAR;
    for (const arc of scene.arcs) {
      const [px, py, seen] = at.point(arc.to[0], arc.to[1]);
      const far = Math.hypot(px - x, py - y);
      if (seen && far < near) [best, near] = [arc.id, far];
    }
    for (const mark of scene.marks) {
      const [px, py] = at.ring(mark.angle);
      const far = Math.hypot(px - x, py - y);
      if (far < near) [best, near] = [mark.id, far];
    }
    const row = rows.find((one) => one.id === best);
    if (row) {
      if (row.point) view.filterTo({ kind: "place", value: spotOf(row.point) });
      return chose(row);
    }
    const where = at.pick(x, y);
    const country = where && countryAt(outline(), where.lon, where.lat);
    if (country && country.code !== "--") view.filterTo({ kind: "country", value: country.code });
    else if (view.state.filter) view.filterTo(null);
  }

  attachInput({
    ...{ box, look, pick, changed },
    degreesPerPixel: () => {
      const at = drawing?.projection(look);
      if (!at) return 0.25;
      return at.kind === "globe" ? 180 / (Math.PI * at.radius) : 180 / at.radius;
    },
  });
  follow.addEventListener("click", () => {
    following = !following;
    follow.setAttribute("aria-pressed", String(following));
  });

  const ready = drawingFor(box, graphics).then((made) => {
    drawing = made;
    restyle();
    frames.want();
    return made.mode;
  });

  function restyle() {
    const mode = drawing?.mode;
    find("#drawn").hidden = mode === undefined;
    if (mode) find("#drawn").textContent = say.t(`drawn.${mode}`);
    follow.disabled = reduced();
    if (reduced() && following) {
      following = false;
      follow.setAttribute("aria-pressed", "false");
    }
    box.setAttribute("aria-label", say.t("globe.label"));
  }

  return {
    ready,
    /** Show these rows. @param {import("./view.js").Row[]} next */
    show(next) {
      rows = next;
      followNew();
      changed();
    },
    /** The next click on the globe sets here. */
    pickHome() {
      picking = true;
      box.classList.add("is-picking");
      box.focus();
    },
    /** What the globe would draw now. */
    scene: () => sceneAt(clock.now()),
    stats: () => stats,
    mode: () => drawing?.mode,
    look,
    following: () => following,
    restyle,
  };
}

// Scene 1, arrival (0-8 s), with no words: a warp, a count of three, the desk's floor unfolding, a
// beam of light that lands as a spark, and points of light that gather onto her outer shell, one
// after another, as her shells of dots open out of the spark (ADR 0570). Sounds ride the same timeline. With reduced motion the warp and the
// floor are left out and the orb fades in.
import { buildOrb } from "eris/orb.js";
import { mulberry32, renderLine } from "eris/soul-text.js";
import { $, EASE, element, reduced, style } from "./director.js";
import { COUNT, TIMES } from "./script.js";

const STARS = 32;
const MOTES = 24;
/** Her centre and her outer shell's radius inside the 360x388 sphere (orb.js shows her at 1.55x). */
const CORE = { x: 180, y: 188 };
const RIM = 76;

/** Build scene 1 and return how far it pushes the greeting back (0 with reduced motion). */
export function arrival(d) {
  const sphere = $("sphere");
  if (reduced) {
    d.orb = buildOrb(document, d.timeline, sphere, { reduced });
    return 0;
  }
  d.orb = buildOrb(document, d.timeline, sphere, {
    arrival: true,
    at: TIMES.arrival,
  });
  d.timeline.at(0, () => d.sound.hum());
  warp(d);
  count(d, sphere);
  floor(d);
  beam(d, sphere);
  motes(d, sphere);
  return TIMES.arrival;
}

/** 0-2 s: starlight stretches from the centre to the edges. */
function warp(d) {
  const random = mulberry32(2026);
  const space = $("space");
  for (let i = 0; i < STARS; i++) {
    const star = element("i", "star");
    const angle = Math.round(random() * 360);
    const from = Math.round(30 + random() * 90);
    const to = Math.round(520 + random() * 360);
    space.append(star);
    d.timeline.add(
      star.animate(
        [
          { opacity: 0, transform: `rotate(${angle}deg) translateX(${from}px) scaleX(0.05)` },
          { opacity: 1, offset: 0.4 },
          { opacity: 0, transform: `rotate(${angle}deg) translateX(${to}px) scaleX(1)` },
        ],
        {
          delay: Math.round(random() * 800),
          duration: 1100,
          easing: "cubic-bezier(.5,0,.9,.4)",
          fill: "both",
        },
      ),
    );
  }
  d.timeline.at(2100, () => {
    for (const star of space.querySelectorAll(".star")) star.remove();
  });
}

/** 2-3.5 s: 3, 2, 1, each a soul-text line where the core will be, with a tick. */
function count(d, sphere) {
  const box = element("div", "count");
  box.setAttribute("aria-hidden", "true");
  sphere.append(box);
  COUNT.forEach((number, i) => {
    const line = { index: 200 + i, words: [{ t: number.t, at: number.at }], out: number.out };
    d.timeline.at(number.at, () => {
      d.sound.tick();
      box.append(renderLine(document, d.timeline, line, style));
    });
  });
  const last = COUNT[COUNT.length - 1]?.out ?? 0;
  d.timeline.at(last + style.jitterMs + style.outMs + 50, () => box.remove());
}

/** 3.5-5 s: the floor grid rolls out towards the person and gives the desk its depth. */
export function floor(d, { instant = false } = {}) {
  const grid = element("div", "floor");
  $("space").append(grid);
  const flat = "rotateX(80deg) scaleY(0.02)";
  const laid = "rotateX(80deg) scaleY(1)";
  d.timeline.add(
    grid.animate(
      [
        { opacity: 0, transform: instant ? laid : flat },
        { opacity: 0.5, transform: laid },
      ],
      { delay: instant ? 0 : 3500, duration: instant ? 0 : 1500, easing: EASE, fill: "both" },
    ),
  );
}

/** 5-6 s: a beam comes down from above and lands as a point: her spark. */
function beam(d, sphere) {
  const ray = element("div", "beam");
  sphere.append(ray);
  d.timeline.at(5000, () => d.sound.breath());
  d.timeline.add(
    ray.animate(
      [
        { offset: 0, opacity: 0, transform: "scaleY(0)" },
        { offset: 0.5, opacity: 1, transform: "scaleY(1)" },
        { offset: 1, opacity: 0, transform: "scaleY(1)" },
      ],
      { delay: 5000, duration: 1200, easing: "ease-in-out", fill: "both" },
    ),
  );
  d.timeline.at(6300, () => ray.remove());
}

/** 6-7.5 s: points of light fly in from the edges and settle on her outer shell, each with a click. */
function motes(d, sphere) {
  const random = mulberry32(88);
  const pieces = [];
  for (let i = 0; i < MOTES; i++) {
    const angle = ((-100 + (i * 360) / MOTES + random() * 10) * Math.PI) / 180;
    const x = Math.round(CORE.x + RIM * Math.cos(angle));
    const y = Math.round(CORE.y + RIM * Math.sin(angle));
    pieces.push({ x, y, angle, land: 6000 + i * 58, gold: i % 6 === 0 });
  }
  d.timeline.at(7500, () => d.sound.chime());
  pieces.forEach((piece, i) => {
    const mote = element("div", piece.gold ? "shard gold" : "shard");
    Object.assign(mote.style, { left: `${piece.x - 2}px`, top: `${piece.y - 2}px` });
    sphere.append(mote);
    const reach = 520 + Math.round(random() * 300);
    const dx = Math.round(Math.cos(piece.angle) * reach);
    const dy = Math.round(Math.sin(piece.angle) * reach);
    d.timeline.add(
      mote.animate(
        [
          { opacity: 0, transform: `translate(${dx}px, ${dy}px) scale(0.4)` },
          { offset: 0.3, opacity: 1 },
          { opacity: 1, transform: "scale(1.6)" },
        ],
        { delay: piece.land - 700, duration: 700, easing: EASE, fill: "both" },
      ),
    );
    // Settled: her shell has opened underneath, so the point melts into it.
    d.timeline.add(
      mote.animate([{ opacity: 1 }, { opacity: 0 }], {
        delay: Math.max(piece.land + 250, 7700),
        duration: 500,
        fill: "forwards",
      }),
    );
    if (i % 2 === 0) d.timeline.at(piece.land, () => d.sound.click());
  });
  d.timeline.at(8400, () => {
    for (const mote of sphere.querySelectorAll(".shard")) mote.remove();
  });
}

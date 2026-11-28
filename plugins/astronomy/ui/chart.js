import { bodyName, byId } from "./catalog.js";
import { jd } from "./clock.js";
import { orbitAt, position } from "./orbits.js";

const NS = "http://www.w3.org/2000/svg";
function node(tag, attrs = {}, parent) {
  const el = document.createElementNS(NS, tag);
  for (const [key, val] of Object.entries(attrs)) el.setAttribute(key, String(val));
  parent?.append(el);
  return el;
}
// Symbol radii in chart coordinates; each marker also has a larger hit target.
const radii = {
  sun: 14,
  mercury: 4,
  venus: 6,
  earth: 7,
  mars: 5,
  jupiter: 11,
  saturn: 9,
  uranus: 8,
  neptune: 8,
  other: 4.5,
};
function background(svg) {
  const defs = node("defs", {}, svg);
  for (const key of Object.keys(radii)) {
    const grad = node(
      "radialGradient",
      { id: `paint-${key}`, cx: "33%", cy: "27%", r: "76%" },
      defs,
    );
    for (const [offset, color] of [
      [0, "lit"],
      [0.55, "mid"],
      [1, "shade"],
    ])
      node("stop", { offset, "stop-color": `var(--${key}-${color})` }, grad);
  }
  const field = node("g", { fill: "var(--sky-ink)", "aria-hidden": "true" }, svg);
  // A stationary, illustrative sky texture. It has no celestial coordinates.
  let seed = 1947;
  const next = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 85; i++)
    node(
      "circle",
      { cx: next() * 640, cy: next() * 370, r: 0.4 + next() * 0.65, opacity: 0.18 + next() * 0.4 },
      field,
    );
}
function disc(group, body, r) {
  const key = Object.hasOwn(radii, body.id) ? body.id : "other";
  const ring = {
    cx: 0,
    cy: 0,
    rx: r * 1.65,
    ry: r * 0.47,
    transform: "rotate(-21)",
    fill: "none",
    stroke: "var(--saturn-mid)",
    "stroke-width": r * 0.25,
  };
  if (key === "saturn") node("ellipse", ring, group);
  if (key === "sun") node("circle", { r: r * 1.65, fill: "var(--sun-mid)", opacity: 0.1 }, group);
  node("circle", { r, fill: `url(#paint-${key})` }, group);
  if (key === "jupiter") {
    for (const y of [-0.38, 0.13, 0.42])
      node(
        "path",
        {
          d: `M ${-r * 0.86} ${y * r} Q 0 ${(y + 0.25) * r} ${r * 0.86} ${y * r}`,
          stroke: "var(--jupiter-shade)",
          "stroke-width": r * 0.14,
          opacity: 0.55,
          fill: "none",
        },
        group,
      );
  }
  if (key === "saturn")
    node(
      "path",
      {
        d: `M ${-ring.rx} 0 A ${ring.rx} ${ring.ry} 0 0 0 ${ring.rx} 0`,
        transform: ring.transform,
        fill: "none",
        stroke: ring.stroke,
        "stroke-width": ring["stroke-width"],
      },
      group,
    );
}

const projected = ([x, y, z], scale) => [320 + x * scale, 185 - (0.6 * y + 0.3 * z) * scale];
export function orbitChart(svg, select) {
  background(svg);
  const paths = node("g", { "aria-hidden": "true" }, svg);
  const markers = node("g", {}, svg);
  let items = [],
    origin,
    selected,
    lastDay;
  function marker(body, center, t) {
    const label = bodyName(body, t);
    const r = center ? 17 : (radii[body.id] ?? radii.other);
    const el = node(
      "g",
      { class: "target", tabindex: 0, role: "button", "aria-label": label, "data-body": body.id },
      markers,
    );
    node("circle", { r: Math.max(15, r + 5), fill: "transparent" }, el);
    const halo = node("circle", { r: r + 4, class: "halo" }, el);
    disc(el, body, r);
    const title = node("title", {}, el);
    title.textContent = label;
    const text = node("text", { "pointer-events": "none" }, el);
    text.textContent = label;
    el.addEventListener("click", () => select(body.id));
    el.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        select(body.id);
      }
    });
    return { body, el, r, halo, text };
  }
  function configure(host, children, selectedId, t, ms) {
    selected = selectedId;
    paths.replaceChildren();
    markers.replaceChildren();
    const day = jd(ms);
    const plotted = children
      .filter((b) => orbitAt(b, day))
      .sort((a, b) => orbitAt(a, day).a - orbitAt(b, day).a);
    items = plotted.map((body, index) => {
      // Spacing by orbit rank leaves the inner planets legible alongside the gas giants.
      const radius = plotted.length === 1 ? 188 : 49 + (211 * index) / (plotted.length - 1);
      return {
        ...marker(body, false, t),
        radius,
        path: node("path", { class: `track${body.id === selected ? " active" : ""}` }, paths),
      };
    });
    origin = marker(byId.get(host), true, t);
    lastDay = null;
    draw(ms);
  }
  function draw(ms) {
    if (!origin) return;
    const day = jd(ms),
      date = Math.floor(day);
    const points = [[origin, [320, 185]]];
    for (const item of items) {
      const orbit = orbitAt(item.body, day);
      const scale = item.radius / (orbit.a * (1 + orbit.e));
      if (date !== lastDay) {
        const coords = [];
        for (let step = 0; step < 100; step++) {
          const p = projected(position(orbit, (2 * Math.PI * step) / 100), scale);
          coords.push(p.map((n) => n.toFixed(2)).join(","));
        }
        item.path.setAttribute("d", `M${coords.join(" L")}Z`);
      }
      points.push([item, projected(position(orbit), scale)]);
    }
    lastDay = date;
    // Place selected labels first; reserve both the planet discs and the earlier labels.
    points.sort(([a], [b]) => Number(b.body.id === selected) - Number(a.body.id === selected));
    const occupied = points.map(([item, [x, y]]) => [
      x - item.r,
      y - item.r,
      x + item.r,
      y + item.r,
    ]);
    for (const [item, [x, y]] of points) {
      item.el.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
      item.halo.setAttribute("visibility", item.body.id === selected ? "visible" : "hidden");
      const width = Math.max(28, (item.text.textContent ?? "").length * 8);
      const offset = item.r + 6;
      const choices = [
        [offset, 4],
        [-width - offset, 4],
        [-width / 2, -offset],
        [-width / 2, offset + 13],
      ];
      let placement;
      for (const [dx, dy] of choices) {
        const box = [x + dx, y + dy - 13, x + dx + width, y + dy + 3];
        if (box[0] < 3 || box[2] > 637 || box[1] < 0 || box[3] > 370) continue;
        if (occupied.some((b) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1]))
          continue;
        occupied.push(box);
        placement = [dx, dy];
        break;
      }
      item.text.setAttribute("visibility", placement ? "visible" : "hidden");
      if (placement) {
        item.text.setAttribute("x", placement[0]);
        item.text.setAttribute("y", placement[1]);
      }
    }
  }
  return { configure, draw };
}

import { fields, MODEL_PALETTES } from "./scene-models.js";

const mix = (a, weight, b) => `color-mix(in srgb, ${a} ${weight}%, ${b})`;
const clear = (color, weight) => mix(color, weight, "transparent");

function trace(ctx, points, close = false) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  if (close) ctx.closePath();
}

export function scenePalette(win, stage, forced) {
  const styles = win.getComputedStyle(stage);
  const token = (name) => styles.getPropertyValue(`--desk-${name}`).trim();
  return {
    ink: forced ? styles.color : token("text"),
    surface: forced ? styles.backgroundColor : token("background"),
    tint: (n) => (forced ? styles.color : token(`chart-${n ?? 6}`)),
    dark: win.document.documentElement.dataset.scheme !== "light",
    forced,
  };
}

function atmosphere(ctx, width, height, p) {
  const { surface, ink } = p;
  ctx.fillStyle = p.forced ? surface : mix(p.tint(8), 6, surface);
  ctx.fillRect(0, 0, width, height);
  if (p.forced) return;
  const radius = Math.max(width, height) * 0.54;
  for (const [x, y, color, strength] of [
    [0.42, 0.34, p.tint(6), 18],
    [0.56, 0.72, p.tint(1), 16],
  ]) {
    const gradient = ctx.createRadialGradient(
      width * x,
      height * y,
      0,
      width * x,
      height * y,
      radius,
    );
    gradient.addColorStop(0, clear(color, strength));
    gradient.addColorStop(0.5, clear(color, strength * 0.31));
    gradient.addColorStop(1, clear(color, 0));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.fillStyle = clear(ink, 26);
  for (let i = 1; i <= 80; i++) {
    const u = (i * 0.754877666) % 1;
    const v = (i * 0.569840291 + u * u * 0.07) % 1;
    const size = i % 9 === 0 ? 1.4 : 0.8;
    ctx.fillRect(u * width, v * height, size, size);
  }
}

// The projector and the lit cross-section share the same origin throughout the orbit.
function projectionLight(ctx, source, target, p) {
  if (p.forced || source.plan >= 1 || !target) return;
  const origin = source.center;
  const end = target.center;
  const radius = target.span * target.scale * 0.44;
  const light = p.tint(MODEL_PALETTES[target.node.id]);
  ctx.save();
  ctx.globalAlpha = 1 - source.plan;
  if (p.dark) ctx.globalCompositeOperation = "screen";
  const beam = ctx.createLinearGradient(origin.x, origin.y, end.x, end.y);
  beam.addColorStop(0, clear(light, 56));
  beam.addColorStop(0.24, clear(light, 19));
  beam.addColorStop(1, clear(light, 1));
  ctx.fillStyle = beam;
  trace(ctx, [origin, { x: end.x - radius, y: end.y }, { x: end.x + radius, y: end.y }], true);
  ctx.fill();
  const flare = ctx.createRadialGradient(
    origin.x,
    origin.y,
    0,
    origin.x,
    origin.y,
    source.scale * 0.9,
  );
  flare.addColorStop(0, clear(p.ink, 74));
  flare.addColorStop(0.16, clear(light, 46));
  flare.addColorStop(1, clear(light, 0));
  ctx.fillStyle = flare;
  ctx.fillRect(
    origin.x - source.scale,
    origin.y - source.scale,
    2 * source.scale,
    2 * source.scale,
  );
  ctx.fillStyle = clear(p.ink, 56);
  for (let i = 1; i <= 110; i++) {
    const t = (i * 0.618034) % 1;
    const scatter = ((i * 0.754878) % 1) - 0.5;
    const x = origin.x + (end.x - origin.x) * t + scatter * t * radius * 1.7;
    const y = origin.y + (end.y - origin.y) * t;
    ctx.fillRect(x, y, 1, 1.3);
  }
  ctx.restore();
}

function sheet(ctx, layer, p, focused, dimmed) {
  const { node, i, face, base, span, depth, at, scale } = layer;
  const accent = p.tint(MODEL_PALETTES[node.id]);
  const rim = p.forced ? p.ink : mix(accent, 54, p.ink);
  ctx.save();
  if (dimmed && !p.forced) ctx.globalAlpha = 0.6;
  trace(ctx, base, true);
  ctx.fillStyle = p.forced ? p.surface : clear(accent, i ? 13 : 40);
  ctx.fill();
  ctx.strokeStyle = p.forced ? p.ink : clear(accent, focused ? 88 : 54);
  ctx.lineWidth = focused ? 1.45 : 0.9;
  ctx.stroke();
  const material = ctx.createLinearGradient(face[2].x, face[2].y, face[14].x, face[14].y);
  material.addColorStop(0, clear(rim, 57));
  material.addColorStop(0.12, clear(accent, 30));
  material.addColorStop(0.44, clear(accent, 6));
  material.addColorStop(0.78, clear(accent, 20));
  material.addColorStop(1, clear(rim, 68));
  trace(ctx, face, true);
  ctx.fillStyle = p.forced ? p.surface : material;
  ctx.fill();
  ctx.strokeStyle = p.forced ? p.ink : clear(rim, focused ? 100 : 72);
  if (!p.forced) {
    ctx.shadowBlur = focused ? 12 : 5;
    ctx.shadowColor = clear(accent, 50);
  }
  ctx.stroke();
  ctx.shadowBlur = 0;
  const rows = fields[node.id];
  if (rows) {
    const step = rows.length > 10 && (layer.plan > 0.65 || p.forced) ? 2 : 1;
    for (let line = 0; line < rows.length; line += step) {
      const points = rows[line].map(([x, h, z]) =>
        at(x * span, ((0.02 + h) * span) / 3.96, z * depth),
      );
      trace(ctx, points);
      if (node.id === "network") {
        for (const point of points) {
          ctx.fillStyle = rim;
          ctx.fillRect(point.x - 1.4, point.y - 1.4, 2.8, 2.8);
        }
      }
      ctx.strokeStyle = p.forced
        ? p.ink
        : clear(rim, (focused ? 61 : 42) + 18 * Math.cos(line / 4));
      ctx.lineWidth = focused ? 1.15 : 0.85;
      ctx.stroke();
    }
  } else {
    const light = at(0, 0.04, 0);
    const radius = Math.max(2, scale * 0.16);
    ctx.beginPath();
    ctx.ellipse(light.x, light.y, radius, radius * 0.68, 0, 0, 2 * Math.PI);
    ctx.fillStyle = p.ink;
    ctx.fill();
  }
  if (!p.forced) {
    const glint = ctx.createRadialGradient(
      face[0].x,
      face[0].y,
      0,
      face[0].x,
      face[0].y,
      Math.max(1, span * scale * 0.48),
    );
    glint.addColorStop(0, clear(p.ink, 96));
    glint.addColorStop(1, clear(p.ink, 0));
    ctx.strokeStyle = glint;
    trace(ctx, face, true);
    ctx.stroke();
  }
  ctx.restore();
}

function leader(ctx, layer, p, active) {
  const { node, label, size, left, tip, center, plan } = layer;
  if (!layer.i) return;
  const accent = p.tint(MODEL_PALETTES[node.id]);
  const end = {
    x: label.x + (((left ? 1 : -1) * size.width) / 2) * (1 - plan),
    y: label.y - (size.height / 2) * plan,
  };
  const start = { x: tip.x + (center.x - tip.x) * plan, y: tip.y + (center.y - tip.y) * plan };
  ctx.strokeStyle = p.forced ? p.ink : clear(mix(accent, 42, p.ink), active ? 84 : 41);
  ctx.lineWidth = active ? 1.4 : 0.8;
  trace(ctx, [start, end]);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(start.x, start.y, active ? 2.5 : 1.7, 0, 2 * Math.PI);
  ctx.fillStyle = p.forced ? p.ink : mix(accent, 50, p.ink);
  ctx.fill();
}

export function paintScene(ctx, layers, width, height, selected, hovered, palette) {
  atmosphere(ctx, width, height, palette);
  const focus = hovered ?? selected;
  const root = layers[0];
  const illuminated = layers.find((l) => l.i && l.node.id === focus) ?? layers[1];
  projectionLight(ctx, root, illuminated, palette);
  const ordered = [...layers].sort((a, b) => a.center.depth - b.center.depth);
  ctx.lineWidth = 1;
  ctx.strokeStyle = palette.forced ? palette.ink : clear(palette.ink, 22);
  for (const layer of ordered) {
    if (layer.i && (layer.plan > 0 || palette.forced)) {
      trace(ctx, [root.center, layer.center]);
      ctx.stroke();
    }
  }
  for (const layer of ordered)
    sheet(
      ctx,
      layer,
      palette,
      layer.node.id === focus,
      focus && focus !== root.node.id && layer.node.id !== focus,
    );
  for (const layer of layers) leader(ctx, layer, palette, layer.node.id === focus);
  return ordered.reverse();
}

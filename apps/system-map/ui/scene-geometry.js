// A section through the computer opens into a radial plan when viewed from above.
export const openingYaw = -0.59;
export const openingPitch = 0.46;
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

function outline(width, depth) {
  const a = width / 2;
  const b = depth / 2;
  const r = width * 0.055;
  const points = [];
  for (const [cx, cz, start] of [
    [a - r, b - r, 0],
    [-a + r, b - r, 0.5],
    [-a + r, -b + r, 1],
    [a - r, -b + r, 1.5],
  ]) {
    for (let step = 0; step <= 5; step++) {
      const angle = (start + step / 10) * Math.PI;
      points.push([cx + r * Math.cos(angle), cz + r * Math.sin(angle)]);
    }
  }
  return points;
}

export function layoutScene(nodes, width, height, yaw, pitch, sizes) {
  const plan = clamp((pitch - openingPitch) / (1 - openingPitch), 0, 1);
  const labelSpace = Math.max(...sizes.map((s) => s.width)) + 12;
  const stackScale = Math.min(
    (width - Math.min(width * 0.48, labelSpace * 2)) / 4.8,
    (height - 54) / 7.35,
  );
  const planScale = Math.min((width - labelSpace) / 8.3, (height - 76) / 8.4);
  const scale = Math.max(1, mix(stackScale, planScale, plan));
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const rise = Math.sqrt(1 - pitch * pitch);
  function project(x, y, z) {
    const forward = x * sin + z * cos;
    return {
      x: width / 2 + (x * cos - z * sin) * scale,
      y: height / 2 - 0.2 * scale + (forward * pitch - y * rise) * scale,
      depth: forward * rise + y * pitch,
    };
  }
  return nodes.map((node, i) => {
    const root = i === 0;
    const number = nodes.length - 1;
    const level = root ? -(number / 2 + 0.35) : (number + 1) / 2 - i;
    const angle = Math.PI / 6 + ((i - 1) * Math.PI * 2) / Math.max(1, number);
    const x = mix(level * 0.16, root ? 0 : Math.cos(angle) * 3.7, plan);
    const y = level * (1 - plan);
    const z = mix(-level * 0.08, root ? 0 : Math.sin(angle) * 3.7, plan);
    const span = root ? 1.45 : mix(3.96 + 0.72 * clamp((width - 410) / 250, 0, 1), 1.28, plan);
    const depth = span * 0.69;
    const at = (dx, dy, dz) => project(x + dx, y + dy, z + dz);
    const rim = outline(span, depth);
    const face = rim.map(([x, z]) => at(x, 0, z));
    const base = rim.map(([x, z]) => at(x, -0.078, z));
    const center = at(0, 0, 0);
    const left = i % 2 === 1;
    const tip = face.reduce((best, p) => ((left ? p.x < best.x : p.x > best.x) ? p : best));
    const bottom = Math.max(...base.map((p) => p.y));
    const size = sizes[i];
    const gap = Math.min(width * 0.052, 36);
    const sideX = tip.x + (left ? -1 : 1) * (gap + size.width / 2);
    const below = bottom + size.height / 2 + 3;
    const label = {
      x: clamp(
        root ? center.x : mix(sideX, center.x, plan),
        size.width / 2 + 3,
        width - size.width / 2 - 3,
      ),
      y: clamp(
        root ? below : mix(tip.y, below, plan),
        size.height / 2 + 3,
        height - size.height / 2 - 3,
      ),
    };
    return { node, i, at, center, span, depth, face, base, label, size, left, tip, plan, scale };
  });
}

export function containsPoint(polygon, x, y) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

// Static group symbols etched into the glass. None encodes a measured value.
export const MODEL_PALETTES = {
  hardware: 6,
  usb: 6,
  sensors: 8,
  network: 8,
  bluetooth: 1,
  apps: 4,
};

const tau = 2 * Math.PI;
function curves(count, shape) {
  return Array.from({ length: count }, (_, line) =>
    Array.from({ length: 57 }, (_, point) => shape(line / (count - 1), point / 56)),
  );
}

const hardware = curves(25, (r, t) => {
  const a = tau * t;
  const ripple = 1 + 0.15 * Math.sin(3 * a + 3 * r);
  const h = 0.77 * (1 - r * r) + 0.19 * Math.sin(3 * a + 4 * r) * r;
  return [0.37 * r * ripple * Math.cos(a), h, 0.37 * r * Math.sin(a)];
});
const usb = curves(17, (r, t) => {
  const a = tau * t + 1.35 * r;
  return [(t - 0.5) * 0.8, 0.18 + 0.16 * Math.cos(a), 0.23 * Math.sin(a) + (r - 0.5) * 0.19];
});
const sensors = curves(15, (r, t) => {
  const u = t * 2 - 1;
  return [u * 0.4, 0.46 * Math.sin(7 * u - 2 * r) * Math.exp(-5 * u * u), (r - 0.5) * 0.65];
});
const sites = [
  [-0.36, 0.03, -0.24],
  [-0.23, 0.15, 0.2],
  [-0.06, 0.36, -0.05],
  [0.04, 0.13, 0.25],
  [0.21, 0.26, -0.21],
  [0.35, 0.08, 0.16],
];
const network = [
  [0, 1],
  [0, 2],
  [1, 2],
  [1, 3],
  [2, 3],
  [2, 4],
  [3, 5],
  [4, 5],
].map(([a, b]) => [sites[a], sites[b]]);
const bluetooth = curves(17, (r, t) => {
  const a = tau * (0.09 + 0.82 * t);
  return [(0.1 + 0.26 * r) * Math.cos(a), 0.12 * (1 - r), (0.1 + 0.27 * r) * Math.sin(a)];
});
const apps = [];
for (const x of [-0.23, 0, 0.23]) {
  for (const z of [-0.18, 0.12]) {
    for (const r of [0.06, 0.08, 0.1]) {
      apps.push([
        [x - r, 0.1, z - r],
        [x + r, 0.1, z - r],
        [x + r, 0.1, z + r],
        [x - r, 0.1, z + r],
        [x - r, 0.1, z - r],
      ]);
    }
  }
}

export const fields = { hardware, usb, sensors, network, bluetooth, apps };

// What stands on the map, as flat shapes: blocks, and the line drawings of this Mac and the things
// outside it. Shapes are [tag, attributes] around the point a thing stands on; CSS gives each class
// its colour. Sizes are floor units.
import { join } from "./dom.js";
import { hexagon, hull, rounded } from "./geometry.js";

const turn = (degrees) => (degrees * Math.PI) / 180;
const rectangle = (w, d, x = 0, z = 0) => [
  [x - w / 2, z - d / 2],
  [x + w / 2, z - d / 2],
  [x + w / 2, z + d / 2],
  [x - w / 2, z + d / 2],
];

/** A block from one height to another: its sides, the darker ones facing right, then its top. */
export function block(cam, outline, low, high) {
  const at = (y) => outline.points.map(([x, z]) => cam(x, y, z));
  const [top, base] = [at(high), at(low)];
  const around = join(hull([...top, ...base]));
  const dark = outline.faces.flatMap(([a, b]) => {
    const [right, back] = [b[1] - a[1], a[0] - b[0]];
    if (back >= 0 || right / Math.hypot(right, back) <= 0.15) return [];
    const face = [cam(a[0], high, a[1]), cam(b[0], high, b[1])];
    face.push(cam(b[0], low, b[1]), cam(a[0], low, a[1]));
    return [["polygon", { class: "dark", points: join(face) }]];
  });
  return [
    ["polygon", { class: "side", points: around }],
    ...dark,
    ["polygon", { class: "edge", points: around }],
    ["polygon", { class: "top", points: join(top) }],
  ];
}

/** The hexagonal block a cell or a thing outside stands on. */
export const tile = (cam, { radius, height, kind }) =>
  block(
    cam,
    rounded(hexagon(0, 0, radius), kind === "mac" ? 14 : 9),
    kind === "outside" ? -20 : 0,
    height,
  );

/** The flat shadow a block of a height throws on the deck, to the right and the front. */
export function shadow(cam, { x, z, radius, height }) {
  const base = rounded(hexagon(x, z, radius), 9).points;
  const [dx, dz] = [height * 1.1 + 5, -(height * 0.55 + 3)];
  const thrown = base.map(([px, pz]) => [px + dx, pz + dz]);
  return join(hull([...base, ...thrown].map(([px, pz]) => cam(px, 0, pz))));
}

/** A drawing turned on the floor: u runs along its front, w into it. */
function drawing(cam, { x = 0, z = 0, y = 0, yaw = 0, size = 1 }) {
  const [c, n] = [Math.cos(turn(yaw)), Math.sin(turn(yaw))];
  const spot = (u, w) => [x + (u * c + w * n) * size, z + (w * c - u * n) * size];
  const at = (u, up, w) => cam(...spot(u, w).toSpliced(1, 0, y + up * size));
  const shapes = [];
  const width = Math.abs(cam(1, 0, 0)[0] - cam(0, 0, 0)[0]) * size;
  const stroke = (units) => Math.max(0.8, units * width).toFixed(2);
  return {
    shapes,
    block(polygon, radius, low, high) {
      const placed = polygon.map(([u, w]) => spot(u, w));
      const outline = rounded(placed, radius * size);
      shapes.push(...block(cam, outline, y + low * size, y + high * size));
    },
    /** A flat shape with round corners on any plane; `on` takes its corners to the screen. */
    sheet(polygon, radius, on, name) {
      const points = rounded(polygon, radius, 4).points.map(([a, b]) => on(a, b));
      shapes.push(["polygon", { class: name, points: join(points) }]);
    },
    line(points, name, units, dash) {
      const placed = join(points.map((point) => at(...point)));
      const dashes = dash?.map((part) => stroke(part)).join(" ");
      const attrs = { class: name, points: placed, "stroke-width": stroke(units) };
      shapes.push(["polyline", { ...attrs, "stroke-dasharray": dashes }]);
    },
    dot(point, units, name = "ink") {
      const [cx, cy] = at(...point).map((v) => v.toFixed(1));
      shapes.push(["circle", { class: name, cx, cy, r: stroke(units) }]);
    },
    at,
    level: (up) => (u, w) => at(u, up, w),
    front:
      (w, up = 0, lean = 0) =>
      (u, v) =>
        at(u, up + v * Math.cos(turn(lean)), w + v * Math.sin(turn(lean))),
  };
}

/** A screen that shows this map, small. */
function screen(pen, on, w, h, low) {
  pen.sheet(rectangle(w, h, 0, low + h / 2), 8, on, "body");
  pen.sheet(rectangle(w - 12, h - 12, 0, low + h / 2), 4, on, "screen");
  const mid = low + h / 2;
  const cells = [
    [0, 0, 15],
    [-34, 0, 8],
    [34, 0, 8],
    [17, 25, 8],
    [-17, -25, 8],
  ];
  for (const [u, v, r] of cells) pen.sheet(hexagon(u, mid + v, r), 1, on, "on-screen");
}

const DRAW = {
  laptop(cam, place) {
    const pen = drawing(cam, { ...place, yaw: -12, size: 0.8 });
    pen.block(rectangle(160, 106), 12, 0, 5);
    pen.sheet(rectangle(132, 47, 0, 17), 5, pen.level(5.2), "low");
    for (const w of [1, 12, 23, 34])
      pen.line(
        [
          [-60, 5.2, w],
          [60, 5.2, w],
        ],
        "keys",
        2,
        [6, 2.4],
      );
    pen.sheet(rectangle(52, 28, 0, -31), 4, pen.level(5.2), "outline");
    screen(pen, pen.front(50, 5, 14), 160, 106, 0);
    return pen.shapes;
  },
  display(cam, place) {
    const pen = drawing(cam, { ...place, yaw: -12, size: 0.8 });
    pen.block(rectangle(64, 46, 0, 0), 8, 0, 4);
    pen.sheet(rectangle(20, 34, 0, 20), 1, pen.front(8), "body");
    screen(pen, pen.front(2, 0, 4), 164, 102, 30);
    return pen.shapes;
  },
  box(cam, place) {
    const base = { ...place, yaw: -12 };
    const pen = drawing(cam, { ...base, x: -14, size: 0.74 });
    pen.block(rectangle(60, 42), 8, 0, 4);
    pen.sheet(rectangle(18, 34, 0, 20), 1, pen.front(8), "body");
    screen(pen, pen.front(2, 0, 4), 160, 100, 30);
    const unit = drawing(cam, { ...base, x: 58, z: base.z - 30, size: 0.74 });
    unit.block(rectangle(58, 58), 14, 0, 34);
    unit.line(
      [
        [-14, 12, -29.5],
        [-4, 12, -29.5],
      ],
      "ink-line",
      2.4,
    );
    unit.line(
      [
        [2, 12, -29.5],
        [12, 12, -29.5],
      ],
      "ink-line",
      2.4,
    );
    return [...pen.shapes, ...unit.shapes];
  },
  router(cam) {
    const pen = drawing(cam, { z: 10, yaw: -18 });
    pen.block(rectangle(120, 76), 13, 0, 22);
    for (const u of [-40, -29, -18]) pen.dot([u, 11, -38], 2.2, u === -18 ? "hole" : "ink");
    pen.line(
      [
        [6, 11, -38],
        [40, 11, -38],
      ],
      "ink-line",
      1.6,
      [4, 4],
    );
    for (const side of [-1, 1]) {
      const rod = [
        [side * 43, 22, 24],
        [side * 52, 88, 30],
      ];
      pen.line(rod, "ink-line", 5.4);
      pen.line(rod, "high-line", 3.2);
      pen.dot(rod[0], 3.6, "joint");
    }
    const on = pen.front(6, 74);
    const wave = (r) =>
      Array.from({ length: 9 }, (_, i) => turn(45 + (i / 8) * 90)).map((a) => [
        r * Math.cos(a),
        r * Math.sin(a) - 7,
      ]);
    for (const r of [13, 23]) {
      const points = join(wave(r).map(([u, v]) => on(u, v)));
      pen.shapes.push(["polyline", { class: "ink-line", points, "stroke-width": 1.5 }]);
    }
    pen.dot([0, 70, 6], 2);
    return pen.shapes;
  },
  servers(cam) {
    const pen = drawing(cam, { z: 6, yaw: -20 });
    for (const low of [0, 29, 58]) {
      pen.block(rectangle(98, 80), 8, low, low + 25);
      pen.dot([-36, low + 12.5, -40], 2.3);
      pen.line(
        [
          [-22, low + 12.5, -40],
          [26, low + 12.5, -40],
        ],
        "ink-line",
        1.6,
        [5, 4],
      );
    }
    return pen.shapes;
  },
  nearby(cam) {
    const pen = drawing(cam, { z: 8, yaw: -14 });
    pen.block(rectangle(52, 34, -26, 14), 5, 0, 4);
    pen.sheet(rectangle(10, 16, -26, 10), 1, pen.front(16), "body");
    const on = pen.front(12, 0, 4);
    pen.sheet(rectangle(82, 52, -26, 40), 5, on, "body");
    pen.sheet(rectangle(72, 42, -26, 40), 2, on, "screen");
    pen.block(rectangle(44, 52, 46, 2), 6, 0, 50);
    pen.line(
      [
        [32, 38, -24],
        [60, 38, -24],
      ],
      "ink-line",
      1.6,
    );
    pen.line(
      [
        [32, 30, -24],
        [60, 30, -24],
      ],
      "ink-line",
      1.6,
    );
    pen.dot([32, 12, -24], 2);
    return pen.shapes;
  },
  drive(cam) {
    const pen = drawing(cam, { z: 8, yaw: 24 });
    const cable = Array.from({ length: 17 }, (_, i) => {
      const [t, m] = [i / 16, 1 - i / 16];
      const mix = (a, b, c, d) =>
        m * m * m * a + 3 * m * m * t * b + 3 * m * t * t * c + t * t * t * d;
      return [mix(26, 30, 52, 70), 2, mix(-32, -56, -60, -50)];
    });
    pen.line(cable, "ink-line", 4.4);
    pen.line(cable, "body-line", 2.4);
    pen.block(rectangle(20, 11, 78, -48), 3, 0, 7);
    pen.block(rectangle(100, 64), 14, 0, 14);
    pen.line(
      [
        [-38, 14.1, 14],
        [38, 14.1, 14],
      ],
      "ink-line",
      1,
    );
    pen.line(
      [
        [-28, 14.1, -14],
        [-8, 14.1, -14],
      ],
      "ink-line",
      2,
    );
    pen.dot([34, 14.1, -14], 2.2);
    return pen.shapes;
  },
  headphones(cam) {
    const pen = drawing(cam, { z: 10, yaw: 22 });
    const band = Array.from({ length: 25 }, (_, i) => Math.PI * (1 - i / 24)).map((a) => [
      46 * Math.cos(a),
      56 + 46 * Math.sin(a),
      0,
    ]);
    const cups = (w, name) => {
      for (const side of [-1, 1])
        pen.sheet(rectangle(26, 58, side * 46, 33), 10, pen.front(w), name);
    };
    cups(12, "low");
    pen.line(band, "ink-line", 8.2);
    pen.line(band, "high-line", 6);
    cups(-10, "high");
    for (const side of [-1, 1])
      pen.sheet(rectangle(9, 44, side * 31, 33), 4, pen.front(-10), "low");
    return pen.shapes;
  },
  mouse(cam) {
    const pen = drawing(cam, { z: 2, yaw: -24 });
    pen.block(rectangle(48, 80), 23, 0, 18);
    pen.line(
      [
        [0, 18.1, 10],
        [0, 18.1, 39],
      ],
      "ink-line",
      1.4,
    );
    pen.line(
      [
        [0, 18.1, 20],
        [0, 18.1, 28],
      ],
      "ink-line",
      4,
    );
    return pen.shapes;
  },
  keyboard(cam) {
    const pen = drawing(cam, { z: 2, yaw: -12 });
    pen.block(rectangle(126, 54), 8, 0, 8);
    for (const w of [16, 5, -6])
      pen.line(
        [
          [-54, 8.2, w],
          [54, 8.2, w],
        ],
        "keys",
        5,
        [7, 3],
      );
    pen.line(
      [
        [-26, 8.2, -17],
        [26, 8.2, -17],
      ],
      "keys",
      5,
    );
    return pen.shapes;
  },
  device(cam) {
    const pen = drawing(cam, { z: 2, yaw: -18 });
    pen.block(rectangle(56, 46, -30, 14), 8, 0, 26);
    pen.dot([-46, 13, -9], 2.2);
    pen.block(rectangle(48, 40, 30, 2), 8, 0, 38);
    pen.dot([16, 19, -18], 2.2);
    pen.line(
      [
        [24, 19, -18],
        [42, 19, -18],
      ],
      "ink-line",
      1.6,
    );
    return pen.shapes;
  },
};

/**
 * The drawing of a thing on the map; `height` is how high its block is. This Mac stands back from
 * its name, further the lower the camera is.
 */
export function object(cam, kind, height = 0) {
  const [[x, y], [right], [, back]] = [cam(0, 0, 0), cam(1, 0, 0), cam(0, 0, 1)];
  const tilt = (y - back) / (right - x);
  return (DRAW[kind] ?? DRAW.device)(cam, { y: height, z: 32 / tilt });
}

// The icons on the cells: one-colour line drawings in a box of 28, by what a cell stands for.
// `line` is drawn, `solid` is filled, and `chip` holds a smaller icon on a controller.
import { s } from "./dom.js";

const ring = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const box = (x, y, w, h, r = 0) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}` +
  `h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z`;

const usb = {
  line: `M0 12V-9.5M0 5.5L-7-.5V-3M0 9L7 3.5V1`,
  solid: `M-3.6-7.5L0-13L3.6-7.5z${ring(0, 12, 2.5)}${ring(-7, -5, 2.3)}${box(5, -3.4, 4.2, 4.2)}`,
};
const bluetooth = { line: "M-5.6-5.6L5.6 5.6L0 11.2V-11.2L5.6-5.6L-5.6 5.6" };
const frame = `${box(-11, -11, 22, 22, 4)}M-5-11v-3.6M5-11v-3.6M-5 11v3.6M5 11v3.6M-11-5h-3.6M-11 5h-3.6M11-5h3.6M11 5h3.6`;

const GLYPHS = {
  // Branches
  network: {
    line: `${ring(0, 0, 11.5)}M-4.8 0a4.8 11.5 0 1 0 9.6 0a4.8 11.5 0 1 0-9.6 0M-11.5 0h23M-9.8-6h19.6M-9.8 6h19.6`,
  },
  apps: {
    line:
      box(1.6, -11, 9.4, 9.4, 2.6) + box(-11, 1.6, 9.4, 9.4, 2.6) + box(1.6, 1.6, 9.4, 9.4, 2.6),
    solid: box(-11, -11, 9.4, 9.4, 2.6),
  },
  usb,
  hardware: { line: "M0-12L10.4-6V6L0 12L-10.4 6V-6zM0 0v12M0 0L-10.4-6M0 0L10.4-6" },
  sensors: {
    line: "M-6-6A8.5 8.5 0 0 0-6 6M6-6A8.5 8.5 0 0 1 6 6M-10.4-10A14.5 14.5 0 0 0-10.4 10M10.4-10A14.5 14.5 0 0 1 10.4 10",
    solid: ring(0, 0, 2.7),
  },
  bluetooth,
  // Network interfaces
  wifi: {
    line: "M-4.2 4.8A6 6 0 0 1 4.2 4.8M-8.5.5A12 12 0 0 1 8.5.5M-12.7-3.7A18 18 0 0 1 12.7-3.7",
    solid: ring(0, 9, 2),
  },
  ethernet: { line: `${box(-11.5, -10.5, 23, 21, 3)}M-6.5 10.5v-7h3.2v-4.5h6.6v4.5h3.2v7` },
  tunnel: {
    line: "M0-12.5L10-8.5V-1C10 5.5 6 9.5 0 12.5C-6 9.5-10 5.5-10-1V-8.5zM-4.2-.2L-1 3L4.6-3.6",
  },
  // Parts
  cpu: {
    line: `${box(-9, -9, 18, 18, 3)}M-5-9v-4.2M0-9v-4.2M5-9v-4.2M-5 9v4.2M0 9v4.2M5 9v4.2M-9-5h-4.2M-9 0h-4.2M-9 5h-4.2M9-5h4.2M9 0h4.2M9 5h4.2`,
    solid: box(-4, -4, 8, 8, 1.4),
  },
  memory: {
    line: `${box(-14, -7.5, 28, 12.5, 1.8)}M-11 5v4M-7 5v4M-3 5v4M3 5v4M7 5v4M11 5v4`,
    solid: box(-10.5, -4.4, 5.2, 6.2) + box(-2.6, -4.4, 5.2, 6.2) + box(5.3, -4.4, 5.2, 6.2),
  },
  disk: {
    line: `${box(-13, -6.5, 27, 13, 2.2)}M-13-3.4h-3M-13 0h-3M-13 3.4h-3`,
    solid: box(-8.5, -3.2, 8, 6.4) + box(2, -3.2, 4.6, 6.4) + ring(10.4, 0, 1.5),
  },
  usbchip: { line: frame, chip: usb },
  btchip: { line: frame, chip: bluetooth },
  // Sensors
  physicalSensors: {
    line: "M-3.3-11.5a3.3 3.3 0 0 1 6.6 0v10.6a6.7 6.7 0 1 1-6.6 0zM0 4V-7M7.5-11h4M7.5-6.5h2.6M7.5-2h4",
    solid: ring(0, 4.9, 3.3),
  },
  thermal: { line: "M-9.4 8A12.5 12.5 0 1 1 9.4 8M1.6-1.8L6.4-6.8", solid: ring(0, 0, 2.6) },
  power: { line: "M-5.5-12v6M5.5-12v6M-9-6H9V-1A9 7.5 0 0 1 0 6.5A9 7.5 0 0 1-9-1zM0 6.5V12.5" },
  batterySensors: {
    line: `${box(-13, -6.5, 23, 13, 2.6)}M13-2.5v5`,
    solid: box(-10, -3.5, 11, 7, 1),
  },
  // Programs
  terminal: { line: `${box(-13.5, -10.5, 27, 21, 3.8)}M-7.5-3.5l4.2 3.6l-4.2 3.6M.5 4.6h7` },
  more: { solid: ring(-8, 0, 2) + ring(0, 0, 2) + ring(8, 0, 2) },
};

// Two apps everyone knows by their icon keep its colours, whatever the theme: they are content.
const APPS = {
  safari: [
    ["path", { class: "plate", d: box(-13, -13, 26, 26, 6), fill: "#ffffff" }], // theme: content
    ["circle", { r: 10, fill: "#1f8bff" }], // theme: content
    ["path", { d: "M0-7.8L2.3 0H-2.3z", fill: "#ff4b3e", transform: "rotate(45)" }], // theme: content
    ["path", { d: "M0 7.8L2.3 0H-2.3z", fill: "#ffffff", transform: "rotate(45)" }], // theme: content
  ],
  finder: [
    ["path", { d: box(-13, -13, 26, 26, 6), fill: "#3d9bff" }], // theme: content
    [
      "path",
      {
        d: "M2.4-13C1.8-7-2-3.8-2.8 1.8H.5C.5 6 1.2 9.8 2.8 13H7a6 6 0 0 0 6-6V-7a6 6 0 0 0-6-6z",
        fill: "#f4f6f9", // theme: content
      },
    ],
    [
      "path",
      {
        d: "M-6.2-6v3.4M6.7-6v3.4M-7.9 4.7Q.2 10.9 8.4 4.7",
        fill: "none",
        stroke: "#0e2e59", // theme: content
        "stroke-width": 1.5,
        "stroke-linecap": "round",
      },
    ],
  ],
};

function draw(doc, { line, solid, chip }) {
  return [
    line && s(doc, "path", { class: "glyph-line", d: line }),
    solid && s(doc, "path", { class: "glyph-solid", d: solid }),
    chip && s(doc, "g", { class: "glyph-chip", transform: "scale(.56)" }, ...draw(doc, chip)),
  ].filter(Boolean);
}

/** The icon of a kind of cell, or nothing for one that has none. @param {Document} doc */
export function glyph(doc, kind) {
  const parts = APPS[kind]
    ? APPS[kind].map(([tag, attrs]) => s(doc, tag, attrs))
    : GLYPHS[kind] && draw(doc, GLYPHS[kind]);
  return parts && s(doc, "svg", { class: "glyph", viewBox: "-15 -15 30 30" }, ...parts);
}

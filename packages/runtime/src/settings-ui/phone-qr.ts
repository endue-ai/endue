/**
 * The pairing QR code of Settings › Phone (ADR 0645) as an SVG: one path through the dark modules,
 * on a light square with the four-module quiet zone a phone's camera needs. The code's colours are
 * its content, not the theme's: a camera reads dark on light only.
 */
import type { PhoneQr } from "@endue-ai/bridge";

const SVG = "http://www.w3.org/2000/svg";
/** The light margin around the code, in modules, as the QR standard asks. */
export const QUIET = 4;

/** The path through the dark modules: one `h1v1h-1z` square each, joined along a row's runs. */
export function qrPath(qr: PhoneQr): string {
  const parts: string[] = [];
  qr.rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (row[x] !== "1") {
        x += 1;
        continue;
      }
      const start = x;
      while (row[x] === "1") x += 1;
      parts.push(`M${start + QUIET} ${y + QUIET}h${x - start}v1h-${x - start}z`);
    }
  });
  return parts.join("");
}

export function qrSvg(qr: PhoneQr, label: string, pixels = 184): SVGSVGElement {
  const side = qr.size + QUIET * 2;
  // icon: own: a QR code, which a camera reads.
  const svg = document.createElementNS(SVG, "svg");
  for (const [key, value] of Object.entries({
    viewBox: `0 0 ${side} ${side}`,
    width: String(pixels),
    height: String(pixels),
    role: "img",
    "aria-label": label,
    "shape-rendering": "crispEdges",
    class: "settings-phone-qr",
    "data-key": "phone-qr",
  }))
    svg.setAttribute(key, value);
  const ground = document.createElementNS(SVG, "rect");
  ground.setAttribute("width", String(side));
  ground.setAttribute("height", String(side));
  ground.setAttribute("class", "settings-phone-qr-ground");
  const dark = document.createElementNS(SVG, "path");
  dark.setAttribute("d", qrPath(qr));
  dark.setAttribute("class", "settings-phone-qr-dark");
  svg.append(ground, dark);
  return svg;
}

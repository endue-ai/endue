/**
 * Eris at the size of a control (ADR 0254, ADR 0570): the same body as her figure, with as few dots
 * as still read at 24 px: her outer shell, the mesh of her middle shell and its gold face. One SVG,
 * styled by `.talk-orb` (bottom.css).
 */
import { basisFor, type Dot, generateMesh, position, VIEW_IDLE } from "./mesh";

/** The dots of each shell at this size. */
const SMALL = { outer: 44, middle: 14, inner: 0 };
const SVG = "http://www.w3.org/2000/svg";
const SIZE = 24;
const R = 10;

export function erisOrb(doc: Document = document): SVGSVGElement {
  const mesh = generateMesh(SMALL);
  const [right, up, eye] = basisFor(VIEW_IDLE);
  const at = (d: Pick<Dot, "h" | "rho" | "th">) => {
    const p = position(d);
    const along = (axis: readonly number[]) =>
      p[0] * (axis[0] ?? 0) + p[1] * (axis[1] ?? 0) + p[2] * (axis[2] ?? 0);
    const point = `${(SIZE / 2 + along(right) * R).toFixed(2)},${(SIZE / 2 - along(up) * R).toFixed(2)}`;
    return { point, near: along(eye) > 0 };
  };
  // A dot is a line of no length with a round cap.
  const dots = (near: boolean) =>
    mesh.dots
      .filter((d) => d.shell === 0 && at(d).near === near)
      .map((d) => `M${at(d).point}h0`)
      .join("");
  const end = (i: number) => at(mesh.dots[i] ?? { h: 0, rho: 0, th: 0 }).point;
  const links = mesh.links.map((l) => `M${end(l.a)}L${end(l.b)}`).join("");
  // icon: own: Eris's orb, her drawing.
  const svg = doc.createElementNS(SVG, "svg") as SVGSVGElement;
  svg.setAttribute("viewBox", `0 0 ${SIZE} ${SIZE}`);
  svg.setAttribute("class", "talk-orb");
  svg.setAttribute("aria-hidden", "true");
  const group = doc.createElementNS(SVG, "g");
  const path = (name: string, d: string) => {
    const el = doc.createElementNS(SVG, "path");
    el.setAttribute("class", name);
    el.setAttribute("d", d);
    group.append(el);
  };
  path("talk-orb-far", dots(false));
  path("talk-orb-links", links);
  path("talk-orb-face", `M${mesh.face.map(end).join("L")}Z`);
  path("talk-orb-dots", dots(true));
  svg.append(group);
  return svg;
}

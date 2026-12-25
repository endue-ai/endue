import { type IconName, iconPath } from "./icons";

const SVG = "http://www.w3.org/2000/svg";

/**
 * An icon of the desk's set as an SVG in the text's colour, for a part drawn without `<desk-icon>`:
 * inside another element's shadow, or on a page that has not defined the elements.
 */
export function iconPicture(name: IconName, size = 16, doc: Document = document): SVGElement {
  // icon: own: the desk's set itself, as <desk-icon> draws it.
  const svg = doc.createElementNS(SVG, "svg");
  const drawn = {
    viewBox: "0 0 24 24",
    width: String(size),
    height: String(size),
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  };
  for (const [attribute, value] of Object.entries(drawn)) svg.setAttribute(attribute, value);
  const path = doc.createElementNS(SVG, "path");
  path.setAttribute("d", iconPath(name));
  svg.append(path);
  return svg;
}

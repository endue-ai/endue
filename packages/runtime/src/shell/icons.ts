/**
 * The shell's drawing of the desk's icon set (`@endue-ai/ui`, endue.ai/design): line icons on a 24
 * viewBox, stroke 2, round caps and joins, colour from the surrounding text.
 */
import { iconPath } from "@endue-ai/ui";

export { iconPath };

/** An icon's name as the shell passes it around: one of the set's, or a name it draws the sparkle for. */
export type IconName = string;

export function icon(name: string, size = 20): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  // icon: own: the desk's set itself, drawn for the shell.
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("data-icon", name);
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", iconPath(name));
  svg.append(path);
  return svg;
}

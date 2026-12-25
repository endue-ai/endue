import { hasIcon, ICONS } from "../icons";
import { Base, reflect, shadow } from "./base";

const SVG = "http://www.w3.org/2000/svg";
/** What a control gives its icon (endue.ai/design): a badge, a small button, a button or menu, a bar. */
const SIZES = ["12", "14", "16", "20"];

const css = `
:host {
  display: inline-flex;
  flex: none;
  color: inherit;
  vertical-align: middle;
}
:host([hidden]) {
  display: none;
}
svg {
  display: block;
}
`;

/**
 * `<desk-icon name="folder">`: an icon of the desk's set (`ICONS`), a line icon on the 24 grid in the
 * colour of the text around it. `size` is 12, 14, 16 (the default) or 20, as its control asks. Beside
 * its words it says nothing; with `label` it stands alone as an image of that name. A name the set
 * lacks draws nothing.
 */
export class DeskIcon extends Base {
  static readonly styles = css;
  static readonly observedAttributes = ["name", "size", "label"];
  readonly #svg = document.createElementNS(SVG, "svg");

  constructor() {
    super();
    const fixed = {
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    };
    for (const [name, value] of Object.entries(fixed)) this.#svg.setAttribute(name, value);
    shadow(this, css, [this.#svg]);
    this.#draw();
  }

  connectedCallback(): void {
    this.#name();
  }

  attributeChangedCallback(): void {
    this.#draw();
    this.#name();
  }

  #draw(): void {
    const size = this.getAttribute("size") ?? "";
    const side = SIZES.includes(size) ? size : "16";
    this.#svg.setAttribute("width", side);
    this.#svg.setAttribute("height", side);
    const name = this.getAttribute("name") ?? "";
    if (!hasIcon(name)) {
      this.#svg.replaceChildren();
      return;
    }
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", ICONS[name]);
    this.#svg.replaceChildren(path);
  }

  /** The host's own name: an image when it has a label, nothing to assistive technology without. */
  #name(): void {
    const label = this.getAttribute("label");
    reflect(this, "role", label ? "img" : null);
    reflect(this, "aria-label", label || null);
  }
}

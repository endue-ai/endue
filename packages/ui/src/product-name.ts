import { PRODUCTS, type Product, productSize, splitProducts } from "./products";

const SVG = "http://www.w3.org/2000/svg";

/**
 * A product's name as endue.ai draws it (ADR 0778): "endue" in the text's own type and colour, then
 * the product's word as its hand-written mark in `--desk-product-mark` (on a fill, the fill's ink),
 * tilted 4 degrees. The word
 * stays in the page as hidden text, so the name is read aloud, found and copied as "endue ID". The
 * mark carries its own size and place, so it draws the same in the shell, an app page and an
 * element's shadow, with no sheet to link.
 */
export function productName(product: Product, doc: Document = document): HTMLSpanElement {
  const mark = PRODUCTS[product];
  const size = productSize(product);
  const name = doc.createElement("span");
  name.className = "desk-product";
  name.dataset.product = product;
  name.style.whiteSpace = "nowrap";

  const svg = doc.createElementNS(SVG, "svg");
  svg.setAttribute("class", "desk-product-mark");
  svg.setAttribute("viewBox", mark.box.join(" "));
  svg.setAttribute("width", `${size.width}em`);
  svg.setAttribute("height", `${size.height}em`);
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  // The outline's baseline on the text's: the part under it reaches below, and the margins keep
  // the taller mark from opening the line.
  svg.style.verticalAlign = `-${size.below}em`;
  svg.style.marginBlock = "-0.2em";
  svg.style.overflow = "visible";
  // On a fill (a primary or danger button) the mark takes the fill's ink, as endue's logo goes
  // mono on a colour: the fill sets `--desk-product-ink` to its text colour.
  svg.style.color = "var(--desk-product-ink, var(--desk-product-mark))";
  svg.style.transform = "translateY(1px) rotate(-4deg)";
  const path = doc.createElementNS(SVG, "path");
  path.setAttribute("d", mark.d);
  svg.append(path);

  // The word itself, for reading and copying, out of sight. It stays inline text of no size: a box
  // of its own (absolute, inline-block) would part "ID" from "로" when the name is read.
  const word = doc.createElement("span");
  word.className = "desk-product-word";
  word.textContent = mark.word;
  word.style.fontSize = "0";

  name.append("endue ", svg, word);
  return name;
}

/**
 * `text` with every product name in it drawn as `productName`, in one span, so a flex row or a
 * button keeps the words and their spaces together; text without a name stays the string it was.
 */
export function productText(text: string, doc: Document = document): string | HTMLSpanElement {
  const pieces = splitProducts(text);
  if (pieces.every((piece) => typeof piece === "string")) return text;
  const line = doc.createElement("span");
  for (const piece of pieces)
    line.append(typeof piece === "string" ? piece : productName(piece.product, doc));
  return line;
}

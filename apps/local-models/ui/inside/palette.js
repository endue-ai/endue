// The colours the GPU draws in, read from the desk's tokens at run time (the chart tokens for the
// quantisation types, text and border for the rest) and read again when the theme changes, so a
// theme, a scheme or high contrast reaches the scene as it reaches the page.

/** @typedef {import("./instances.js").Palette} Palette @typedef {import("./instances.js").Rgb} Rgb */

/**
 * Any CSS colour as red, green and blue from 0 to 1, by painting it: the canvas reads every colour
 * syntax the page does. Black when it cannot.
 * @param {Document} doc @returns {(css: string) => Rgb}
 */
export function cssColors(doc) {
  const canvas = doc.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  return (css) => {
    if (!ctx || !css || globalThis.CSS?.supports?.("color", css) === false) return [0, 0, 0];
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return [r / 255, g / 255, b / 255];
  };
}

/**
 * The palette under the theme now.
 * @param {HTMLElement} root @param {(css: string) => Rgb} toRgb @returns {Palette}
 */
export function readPalette(root, toRgb) {
  const style = getComputedStyle(root);
  const token = (/** @type {string} */ name) =>
    toRgb(style.getPropertyValue(`--desk-${name}`).trim());
  const charts = Array.from({ length: 10 }, (_, i) => token(`chart-${i + 1}`));
  return {
    chart: (n) => charts[(n - 1) % 10] ?? charts[0],
    text: token("text"),
    muted: token("text-muted"),
    border: token("border"),
  };
}

/** Hear the theme change on the page's root. @param {HTMLElement} root @param {() => void} fn */
export function watchTheme(root, fn) {
  const observer = new MutationObserver(fn);
  observer.observe(root, {
    attributes: true,
    attributeFilter: ["style", "data-scheme", "data-contrast"],
  });
  const media = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
  media?.addEventListener?.("change", fn);
  return () => {
    observer.disconnect();
    media?.removeEventListener?.("change", fn);
  };
}

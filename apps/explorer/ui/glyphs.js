// The explorer's file and folder icons: each glyph (file-icons.js) is an icon of the desk's set,
// drawn with `<desk-icon>` (@endue-ai/ui) in the colour of the row's muted text. A glyph keeps its
// own name on the row (`data-glyph`), so a kind the set draws alike stays told apart.

/**
 * @typedef {import("./file-icons.js").Glyph} Glyph
 * @typedef {import("./file-icons.js").Icon} Icon
 */

/** The set's icon for each glyph. @type {Record<Glyph, string>} */
export const GLYPHS = {
  folder: "folder",
  "folder-open": "folder",
  home: "folder",
  link: "link",
  more: "more",
  file: "file",
  text: "note",
  license: "file",
  sheet: "table",
  markdown: "note",
  readme: "book",
  code: "braces",
  style: "palette",
  data: "braces",
  terminal: "terminal",
  config: "settings",
  lock: "key",
  key: "key",
  git: "branch",
  package: "box",
  image: "image",
  video: "play",
  audio: "music",
  archive: "archive",
  slides: "slides",
  font: "file",
  database: "database",
  book: "book",
};

/**
 * An icon as a `<desk-icon>`: hidden from assistive technology (the row's name says what it is),
 * its glyph and tone in `data-glyph` and `data-tone`.
 * @param {Document} doc
 * @param {Icon} icon
 * @returns {HTMLElement}
 */
export function drawIcon(doc, icon) {
  const el = doc.createElement("desk-icon");
  el.className = "icon";
  el.setAttribute("name", GLYPHS[icon.glyph] ?? GLYPHS.file);
  el.setAttribute("aria-hidden", "true");
  el.setAttribute("data-glyph", icon.glyph);
  el.setAttribute("data-tone", icon.tone);
  return el;
}

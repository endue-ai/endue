// The formats Docs opens: the name the header shows and the id of the noun a reason uses (a message of the catalog).

/** @type {Record<string, [name: string, noun: string]>} */
export const FORMATS = {
  docx: ["Word document", "noun.word"],
  docm: ["Word macro-enabled document", "noun.word"],
  dotx: ["Word template", "noun.wordTemplate"],
  dotm: ["Word macro-enabled template", "noun.wordTemplate"],
  doc: ["Word 97-2003 document", "noun.word"],
  dot: ["Word 97-2003 template", "noun.wordTemplate"],
  odt: ["OpenDocument text", "noun.odt"],
  ott: ["OpenDocument text template", "noun.odtTemplate"],
  fodt: ["Flat OpenDocument text", "noun.odt"],
  sxw: ["OpenOffice.org 1.0 text", "noun.sxw"],
  rtf: ["Rich Text Format", "noun.rtf"],
  pages: ["Pages document", "noun.pages"],
  hwp: ["Hangul document (HWP 5.0)", "noun.hangul"],
  hwpx: ["Hangul document (HWPX)", "noun.hangul"],
  abw: ["AbiWord document", "noun.abw"],
  wpd: ["WordPerfect document", "noun.wpd"],
  wps: ["Microsoft Works document", "noun.works"],
  gdoc: ["Google Docs shortcut", "noun.gdoc"],
};

export const formatName = (/** @type {string} */ format) =>
  FORMATS[format]?.[0] ?? "Unknown format";

export const noun = (/** @type {string} */ format) => FORMATS[format]?.[1] ?? "noun.document";

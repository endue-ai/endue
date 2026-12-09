// The names of the formats Slides opens, in English: the model carries a name, the page words it
// from its message (`format.<id>`).

export const FORMATS = /** @type {Record<string, string>} */ ({
  pptx: "PowerPoint presentation",
  pptm: "PowerPoint presentation with macros",
  ppsx: "PowerPoint slide show",
  ppsm: "PowerPoint slide show with macros",
  potx: "PowerPoint template",
  potm: "PowerPoint template with macros",
  ppt: "PowerPoint 97-2003 presentation",
  pps: "PowerPoint 97-2003 slide show",
  pot: "PowerPoint 97-2003 template",
  odp: "OpenDocument presentation",
  otp: "OpenDocument presentation template",
  fodp: "Flat OpenDocument presentation",
  key: "Keynote presentation",
  gslides: "Google Slides shortcut",
});

/** The names of what is not a presentation, by the id of their message. */
const OTHER = /** @type {Record<string, string>} */ ({
  zip: "ZIP archive",
  compound: "Compound file",
  empty: "Empty file",
  odf: "OpenDocument file",
  encrypted: "Encrypted Office document",
  xml: "XML document",
  unknown: "Unknown format",
});

/** The message id of a format's name; none for a name this does not know. */
export function formatId(/** @type {string} */ name) {
  const found = [...Object.entries(FORMATS), ...Object.entries(OTHER)].find(([, n]) => n === name);
  return found ? `format.${found[0]}` : undefined;
}

/** The name of a format in the person's language. */
export function formatText(
  /** @type {import("@endue-ai/app-sdk").AppMessages["t"]} */ t,
  /** @type {string} */ name,
) {
  const id = formatId(name);
  return id ? t(id) : name;
}

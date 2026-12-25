// The words of the details rows and header: what the formats name in English (a label, a depth,
// a value) said in the desk's language. The models keep the English (an agent reads the EXIF
// fields); the view says it through here every time it draws, so a change of language shows.
import { t, wording } from "./words.js";

/** Row labels the formats give, and the id of the message that words each. */
const LABELS = /** @type {Record<string, string>} */ ({
  Format: "row.format",
  "Pixel size": "row.pixelSize",
  "File size": "row.fileSize",
  Colour: "row.colour",
  Frames: "row.frames",
  Slice: "row.slice",
  Why: "row.why",
  Compression: "row.compression",
  Range: "row.range",
  Shown: "row.shown",
  Entries: "row.entries",
  Volume: "row.volume",
  Bounds: "row.bounds",
  Records: "row.records",
  Frame: "row.frame",
  Modality: "row.modality",
  Bits: "row.bits",
  Window: "row.window",
  Camera: "row.camera",
  Lens: "row.lens",
  "Exposure time": "row.exposureTime",
  Aperture: "row.aperture",
  "Focal length": "row.focalLength",
  "Date taken": "row.dateTaken",
  "GPS position": "row.gps",
  Software: "row.software",
  "Embedded preview": "label.embeddedPreview",
});

/** @param {string} label */
export const labelText = (label) => (LABELS[label] ? t(LABELS[label]) : label);

/** The words a colour or depth descriptor is made of ("8-bit greyscale with alpha, lossless"). */
const DEPTH = /** @type {Record<string, string>} */ ({
  "greyscale with alpha": "depth.greyscaleAlpha",
  "colour-mapped": "depth.colourMapped",
  "tone-mapped": "depth.toneMapped",
  "with alpha": "depth.withAlpha",
  greyscale: "depth.greyscale",
  colour: "depth.colour",
  indexed: "depth.indexed",
  progressive: "depth.progressive",
  lossy: "depth.lossy",
  lossless: "depth.lossless",
  uncompressed: "depth.uncompressed",
  stretched: "depth.stretched",
  float: "depth.float",
  integer: "depth.integer",
  vector: "depth.vector",
  mask: "depth.mask",
  luminance: "depth.luminance",
  alpha: "depth.alpha",
  preview: "depth.preview",
  entry: "depth.entry",
});
const DEPTH_WORDS = new RegExp(
  `\\b(${Object.keys(DEPTH)
    .sort((a, b) => b.length - a.length)
    .join("|")})\\b`,
  "g",
);
/** A colour or depth descriptor with its English words said: one pass, so a word said is not read again. */
export const depthText = (/** @type {string} */ depth) =>
  depth.replace(DEPTH_WORDS, (word) => t(DEPTH[word] ?? word));

/**
 * One details row as the page shows it.
 * @param {{ label: string, value: string, say?: import("./words.js").Words }} row
 */
export const rowText = (row) => ({
  label: labelText(row.label),
  value: row.say ? wording(row.say) : row.label === "Colour" ? depthText(row.value) : row.value,
});

/** A format's name: only "Unknown" is a word. @param {string} format */
export const formatText = (format) => (format === "Unknown" ? t("format.unknown") : format);

/**
 * The line under the name: format, pixel size, what the picture is, the slice.
 * @param {{ format: string, label?: string, slice?: { index: number, count: number } }} image
 * @param {{ width: number, height: number } | null} size
 */
export const headerText = (image, size) =>
  [
    formatText(image.format),
    size ? `${size.width} × ${size.height}` : "",
    image.label ? labelText(image.label) : "",
    image.slice ? t("header.slice", { n: image.slice.index + 1, count: image.slice.count }) : "",
  ]
    .filter(Boolean)
    .join(" · ");

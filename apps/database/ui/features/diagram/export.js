// A diagram as an image (PG-55): Export as SVG (vector, the theme's colours and font as values) or
// PNG at 1x or 2x, written where the person picks in the desk's save dialog (dialog.save), with one
// perm.request when the desk refuses the write (ADR 0260: the manifest's fs:write of /** declares
// it); or a PNG copied to the clipboard. The image holds the diagram alone (svg.js). No DOM: the
// page's imager (imager.js) resolves the colours and draws the PNG.

import { withGrant, writeScope } from "../../console-files.js";
import { t as messageText } from "../../strings/index.js";
import { imagerOf } from "./imager.js";
import { documentOf, sizeOfDocument } from "./svg.js";

/**
 * @typedef {import("../../feature-host.js").Deps} Deps
 * @typedef {import("./controller.js").Target} Target
 * @typedef {"svg" | "png" | "png2x"} Format
 */

const FORMATS = /** @type {const} */ (["svg", "png", "png2x"]);
const EXT = { svg: "svg", png: "png", png2x: "png" };
/** The message that names each format. */
const NAMES = {
  svg: "features.diagram.export.svg",
  png: "features.diagram.export.png",
  png2x: "features.diagram.export.pngAtX",
};

const imager = () => {
  const found = imagerOf();
  if (!found) throw new Error(messageText("features.diagram.export.thisPageCannotDrawTheDiagram"));
  return found;
};

/** The diagram's SVG document, its size and the name it is saved under. */
export function imageOf(/** @type {Target} */ t) {
  const title = `${t.conn.name} · ${t.state.id}`;
  const svg = documentOf(
    t.state.layout,
    imager().palette(),
    messageText("features.diagram.export.erDiagramOf", { title }),
  );
  return { svg, size: sizeOfDocument(t.state.layout), base: `er-${t.conn.name}-${t.state.id}` };
}

/** A file name with the format's extension, safe on every file system. */
const fileName = (/** @type {string} */ base, /** @type {Format} */ format) => {
  const safe = base
    .normalize("NFC")
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, "-")
    .replace(/\s+/gu, "-")
    .replace(/-{2,}/gu, "-")
    .replace(/^[.-]+|[.-]+$/gu, "")
    .slice(0, 80);
  return `${safe || "er-diagram"}.${EXT[format]}`;
};

/** The image's bytes: the SVG as text, a PNG as base64 (and the scale it was drawn at). */
async function contentOf(/** @type {Target} */ t, /** @type {Format} */ format) {
  const { svg, size } = imageOf(t);
  if (format === "svg") return { content: svg, encoding: "utf8", scale: 1 };
  const want = format === "png2x" ? 2 : 1;
  const png = await imager().png(svg, size.w, size.h, want);
  return { content: png.base64, encoding: "base64", scale: png.scale, want };
}

/**
 * Export a diagram where the person picks (or to `args.path`).
 * @param {Deps} deps
 * @param {Target} t
 * @param {{ format?: unknown, path?: unknown }} args
 */
export async function exportDiagram(deps, t, args) {
  const format = FORMATS.includes(/** @type {Format} */ (args.format))
    ? /** @type {Format} */ (args.format)
    : /** @type {Format | undefined} */ (
        await deps.pick(messageText("features.diagram.export.databaseExportTheErDiagramAs"), [
          {
            id: "svg",
            label: messageText("features.diagram.export.svg"),
            detail: messageText("features.diagram.export.vectorInTheThemeSColours"),
          },
          {
            id: "png",
            label: messageText("features.diagram.export.png"),
            detail: messageText("features.diagram.export.atItsSizeOnScreen"),
          },
          {
            id: "png2x",
            label: messageText("features.diagram.export.pngAtX"),
            detail: messageText("features.diagram.export.twiceAsSharp"),
          },
        ])
      );
  if (!format) throw deps.cancelled(messageText("features.diagram.export.notExported"));
  const { base } = imageOf(t);
  let path = typeof args.path === "string" && args.path ? args.path : "";
  if (!path) {
    const picked = await deps.bridge.call("dialog.save", {
      title: messageText("features.diagram.export.exportTheErDiagram"),
      suggestedName: fileName(base, format),
      filters: [
        {
          name: messageText("features.diagram.export.image", {
            format: messageText(NAMES[format]),
          }),
          extensions: [EXT[format]],
        },
      ],
    });
    if (picked.cancelled || !picked.path)
      throw deps.cancelled(messageText("features.diagram.export.notExported"));
    path = picked.path;
  }
  const { content, encoding, scale, want } = await contentOf(t, format);
  const scope = writeScope(path);
  await withGrant(
    deps.bridge,
    scope,
    () =>
      deps.bridge.call("fs.write", {
        path,
        content,
        encoding: /** @type {"utf8" | "base64"} */ (encoding),
        scope,
      }),
    messageText("features.diagram.export.toExport", { path }),
  );
  const done = { format: messageText(NAMES[format]), path, scale: scale.toFixed(2) };
  deps.say(
    want && scale < want
      ? messageText("features.diagram.export.exportedSmaller", done)
      : messageText("features.diagram.export.exportedTheDiagramAsTo", done),
  );
  return { path, format, scale };
}

/** Copy a diagram onto the clipboard as a PNG. */
export async function copyDiagram(/** @type {Deps} */ deps, /** @type {Target} */ t) {
  const { content } = await contentOf(t, "png");
  const done = await imager().copy(content);
  deps.say(
    done
      ? messageText("features.diagram.export.copiedTheDiagramAsAnImage")
      : messageText("features.diagram.export.couldNotCopyTheDiagramThe"),
  );
  return done;
}

// The details of an archive as a person reads them. The formats name each fact in English (a label,
// sometimes a value); the page words the ones it knows and shows the rest as the file wrote them
// (a package's own control fields).
import { t } from "./words.js";

const LABELS = /** @type {Record<string, string>} */ ({
  Name: "detail.name",
  Version: "detail.version",
  Release: "detail.release",
  Summary: "detail.summary",
  Architecture: "detail.architecture",
  License: "detail.license",
  Platform: "detail.platform",
  Authors: "detail.authors",
  Homepage: "detail.homepage",
  Folders: "detail.folders",
  Files: "detail.files",
  "Archive name": "detail.archiveName",
  Created: "detail.created",
  Data: "detail.data",
  Volume: "detail.volume",
  Names: "detail.names",
  Streams: "detail.streams",
  Payload: "detail.payload",
  Signature: "detail.signature",
  Header: "detail.header",
  Comment: "detail.comment",
  "Piece length": "detail.pieceLength",
  Pieces: "detail.pieces",
  "Created by": "detail.createdBy",
  Private: "detail.private",
  "Info hash": "detail.infoHash",
  "Info hash (v2)": "detail.infoHashV2",
});

/** A detail's label: the catalog's when Archives names it, else the file's own. @param {string} label */
export function detailLabel(label) {
  const id = LABELS[label];
  if (id) return t(id);
  const tracker = /^Tracker (\d+)$/.exec(label);
  return tracker ? t("detail.tracker", { n: tracker[1] ?? "" }) : label;
}

/** A detail's value: only a yes is Archives' own word. @param {string} value */
export const detailValue = (value) => (value === "Yes" ? t("detail.yes") : value);

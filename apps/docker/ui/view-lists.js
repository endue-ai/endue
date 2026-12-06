// The rows of each list, filtered and sorted by its query (query.js): the containers and Compose
// projects (view-containers.js), images with their size against the largest, volumes and networks.
// Each renderer returns the row specs (tree.js) and the nodes to draw, a column header first
// (view-list-head.js).

import { NONE } from "./cell-words.js";
import { el, empty, row, span } from "./dom.js";
import { parseSize } from "./overview.js";
import { viewImages, viewNetworks, viewVolumes } from "./query.js";
import { drawn, noMatch } from "./view-list-head.js";

export { renderCompose, renderContainers } from "./view-containers.js";

/**
 * @typedef {import("./view-list-head.js").Spec} Spec
 * @typedef {import("./view-list-head.js").Metrics} Metrics
 * @typedef {import("./view-list-head.js").Drawn} Drawn
 * @typedef {import("./query.js").Prefs} Prefs
 */

/** A digest reference as it fits a row: `repo@sha256:4f53cda18c2b…`; the item keeps the whole. */
const shortDigest = (/** @type {string} */ ref) =>
  ref.replace(/@(sha256:[0-9a-f]{12})[0-9a-f]+$/, "@$1…");

/** @param {Document} doc @param {import("./lists.js").ImagesModel} model @param {Prefs} prefs @returns {Drawn} */
export function renderImages(doc, model, prefs) {
  if (model.images.length === 0)
    return drawn(doc, "images", prefs, [
      empty(doc, "No images. U pulls one, B builds one from a Dockerfile."),
    ]);
  const shown = viewImages(model.images, prefs.query, prefs.sort);
  if (shown.length === 0) return drawn(doc, "images", prefs, [noMatch(doc, prefs)]);
  const largest = Math.max(1, ...model.images.map((i) => parseSize(i.size)));
  return drawn(
    doc,
    "images",
    prefs,
    shown.map((image) => {
      const used =
        image.containers === null
          ? NONE
          : image.containers === 0
            ? "unused"
            : `${image.containers} container${image.containers === 1 ? "" : "s"}`;
      const share = Math.max(2, Math.round((parseSize(image.size) / largest) * 100));
      const bar = el(
        doc,
        "span",
        { class: "bar", "aria-hidden": "true" },
        el(doc, "span", { class: "fill" }),
      );
      /** @type {HTMLElement} */ (bar.firstChild).style.width = `${share}%`;
      const item = /** @type {const} */ ({
        kind: "image",
        id: image.id,
        ref: image.ref,
        dangling: image.dangling,
        containers: image.containers,
      });
      return row(
        doc,
        `image${image.dangling ? " dangling" : ""}`,
        item,
        1,
        [
          el(
            doc,
            "span",
            { class: "name", title: image.ref },
            image.dangling ? "<none>" : shortDigest(image.ref),
          ),
          span(doc, "id muted", image.id.replace(/^sha256:/, "").slice(0, 12)),
          el(doc, "span", { class: "size" }, bar, span(doc, "value", image.size)),
          span(doc, "created muted", image.created.replace(/ [+-]\d{4} \w+$/, "")),
          span(doc, `used${image.containers ? "" : " muted"}`, used),
        ],
        undefined,
        { key: `image:${image.id}:${image.ref}`, markable: true },
      );
    }),
  );
}

/** @param {Document} doc @param {import("./lists.js").VolumesModel} model @param {Prefs} prefs @returns {Drawn} */
export function renderVolumes(doc, model, prefs) {
  if (model.volumes.length === 0)
    return drawn(doc, "volumes", prefs, [
      empty(doc, "No volumes. Containers make them when they mount one."),
    ]);
  const shown = viewVolumes(model.volumes, prefs.query, prefs.sort);
  if (shown.length === 0) return drawn(doc, "volumes", prefs, [noMatch(doc, prefs)]);
  return drawn(
    doc,
    "volumes",
    prefs,
    shown.map((v) =>
      row(
        doc,
        `volume${v.anonymous ? " anonymous" : ""}`,
        { kind: "volume", name: v.name },
        1,
        [
          el(
            doc,
            "span",
            { class: "name", title: v.name },
            v.anonymous ? `${v.name.slice(0, 12)}…` : v.name,
          ),
          span(doc, "driver muted", v.driver),
          v.anonymous ? span(doc, "desk-badge", "anonymous") : undefined,
          v.project ? span(doc, "project muted", v.project) : undefined,
        ],
        undefined,
        { key: `volume:${v.name}`, markable: true },
      ),
    ),
  );
}

/** @param {Document} doc @param {import("./lists.js").NetworksModel} model @param {Prefs} prefs @returns {Drawn} */
export function renderNetworks(doc, model, prefs) {
  const shown = viewNetworks(model.networks, prefs.query, prefs.sort);
  if (shown.length === 0) return drawn(doc, "networks", prefs, [noMatch(doc, prefs)]);
  return drawn(
    doc,
    "networks",
    prefs,
    shown.map((n) =>
      row(
        doc,
        `network${n.builtin ? " builtin" : ""}`,
        { kind: "network", id: n.id, name: n.name, builtin: n.builtin },
        1,
        [
          span(doc, "name", n.name),
          span(doc, "driver muted", n.driver),
          span(doc, "scope muted", n.scope),
          n.internal ? span(doc, "desk-badge", "internal") : undefined,
          n.builtin ? span(doc, "desk-badge", "built in") : undefined,
          n.project ? span(doc, "project muted", n.project) : undefined,
        ],
        undefined,
        { key: `network:${n.id}`, markable: !n.builtin },
      ),
    ),
  );
}

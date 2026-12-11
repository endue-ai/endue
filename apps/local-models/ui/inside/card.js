// A part's card and its name: what the part is called, one sentence on what it does (from the
// catalog), its tensors with their shapes and types, and its bytes with its share of the file, or
// what its server stated of it and that nothing more was.
import { h, iconButton } from "../dom.js";
import { formatBytes } from "../models.js";
import { number, t } from "../say.js";

/** @typedef {import("./parts.js").Part} Part @typedef {import("./parts.js").Scene} Scene */

/** The tensors a card lists by name; the rest are counted. */
const LISTED = 24;

/** Each kind's name, its name when it stands for every block, and what it does. */
const NAMES = {
  embedding: "inside.part.embedding",
  attention: "inside.part.attention",
  ffn: "inside.part.ffn",
  norm: "inside.part.norm",
  output: "inside.part.output",
  other: "inside.part.other",
};
const ALL = {
  attention: "inside.part.attentionAll",
  ffn: "inside.part.ffnAll",
  norm: "inside.part.normAll",
};
const WHAT = {
  embedding: "inside.what.embedding",
  attention: "inside.what.attention",
  ffn: "inside.what.ffn",
  norm: "inside.what.norm",
  output: "inside.what.output",
  other: "inside.what.other",
};

/** A part's name, in the window's words. @param {Part} part */
export function nameOf(part) {
  if (part.block !== undefined) return t(NAMES[part.kind], { block: number(part.block + 1) });
  return t(part.kind in ALL ? ALL[/** @type {keyof ALL} */ (part.kind)] : NAMES[part.kind]);
}

/** A part's bytes and share of the file, or that its server stated none. @param {Part} part @param {Scene} scene */
export function bytesOf(part, scene) {
  if (part.bytes === undefined) return t("inside.card.noBytes");
  const share = scene.dataSize ? part.bytes / scene.dataSize : 0;
  return t("inside.card.bytes", {
    bytes: formatBytes(part.bytes),
    share: number(share, { style: "percent", maximumFractionDigits: share < 0.01 ? 2 : 1 }),
  });
}

/** The words that name a part for a list or a reader: its name, type and bytes. @param {Part} part */
export function summaryOf(part) {
  if (!part.stated) return `${nameOf(part)}, ${t("inside.notStated")}`;
  return [nameOf(part), part.type, part.bytes === undefined ? undefined : formatBytes(part.bytes)]
    .filter(Boolean)
    .join(", ");
}

/**
 * The card of a part.
 * @param {Part} part @param {Scene} scene @param {() => void} close
 */
export function cardOf(part, scene, close) {
  const id = `lm-in-card-${part.id.replace(/\W/g, "-")}`;
  const shown = part.tensors.slice(0, LISTED);
  const more = part.tensors.length - shown.length;
  return h(
    "section.lm-in-card",
    {
      role: "dialog",
      "aria-labelledby": id,
      dataset: { part: part.id },
      onKeydown: (/** @type {KeyboardEvent} */ e) => e.key === "Escape" && close(),
    },
    h(
      "header.lm-in-card-head",
      null,
      h(`h3#${id}.lm-in-card-title`, null, nameOf(part)),
      iconButton("x", t("inside.card.close"), close),
    ),
    h("p.lm-in-card-what", null, t(WHAT[part.kind])),
    part.stated ? null : h("p.lm-in-card-note", null, t("inside.notStated")),
    part.heads
      ? h(
          "p.lm-in-card-fact",
          null,
          t("inside.card.heads", { count: part.heads, value: number(part.heads) }),
        )
      : null,
    ...part.facts.map(([fact, value]) =>
      h("p.lm-in-card-fact", null, t(fact, { value: number(value) })),
    ),
    h("p.lm-in-card-bytes", null, bytesOf(part, scene)),
    shown.length
      ? h(
          "table.lm-in-tensors",
          null,
          h("caption", null, t("inside.card.tensors")),
          h(
            "tbody",
            null,
            shown.map((tensor) =>
              h(
                "tr",
                null,
                // In a block's card the block is in the title: its tensors drop the "blk.N." prefix.
                h(
                  "th",
                  { scope: "row", title: tensor.name },
                  part.block === undefined ? tensor.name : tensor.name.replace(/^blk\.\d+\./, ""),
                ),
                h("td", null, `[${tensor.shape.map((n) => number(n)).join(" × ")}]`),
                h("td", null, tensor.type),
              ),
            ),
          ),
        )
      : null,
    more > 0
      ? h("p.lm-in-card-more", null, t("inside.card.more", { count: more, value: number(more) }))
      : null,
  );
}

/**
 * The editor's Paper section (LK-10, ADR 0789): the page a person's document sits on, per scheme. A
 * sample page drawn with the paper the desk shows now (the draft previewed, the gate's fixes in), a
 * colour for each value of the scheme's `paper` layer, labelled with the layer's keys as the palette
 * labels token names, and Ink's paper back, which takes the layer out. A value left out stays Ink's.
 */
import type { ThemePaper } from "@endue-ai/bridge";
import { paper as INK } from "@endue-ai/ui";
import { h } from "../shell/dom";
import { variantOf } from "./draft";
import { colorField } from "./fields";
import type { SectionContext } from "./sections";

/** Each value of the layer: its key, the token it sets and the field's key. */
export const PAPER_FIELDS: ReadonlyArray<readonly [keyof ThemePaper, keyof typeof INK, string]> = [
  ["surface", "paper", "paper-surface"],
  ["text", "paperText", "paper-text"],
  ["textMuted", "paperTextMuted", "paper-text-muted"],
  ["border", "paperBorder", "paper-border"],
];

/** The section, folded unless `open` (after Ink's paper is put back, say). */
export function paperSection(c: SectionContext, open = false): HTMLElement {
  const variant = variantOf(c.draft, c.scheme);
  const hasOwn = () => Object.keys(variant.paper ?? {}).length > 0;
  const ink = h(
    "button",
    {
      type: "button",
      class: "btn btn-outline",
      "data-key": "paper-ink",
      hidden: !hasOwn(),
      onClick: () => {
        delete variant.paper;
        c.changed();
        const again = paperSection(c, true);
        ink.closest("details")?.replaceWith(again);
        again.querySelector<HTMLElement>('[data-key="paper-surface"]')?.focus();
      },
    },
    c.tr("paperInk"),
  );
  const fields = PAPER_FIELDS.map(([key, token, field]) =>
    colorField(
      key,
      variant.paper?.[key] ?? c.tokens[token] ?? INK[token],
      (value) => {
        variant.paper = { ...variant.paper, [key]: value };
        ink.hidden = false;
        c.changed();
      },
      field,
    ),
  );
  return h(
    "details",
    { class: "theme-section", "data-section": "paper", open: open ? true : undefined },
    h("summary", { class: "theme-section-title" }, c.tr("paper")),
    h(
      "div",
      { class: "theme-section-body" },
      h("p", { class: "theme-note" }, c.tr("paperNote")),
      h(
        "div",
        { class: "theme-paper-sample", "aria-hidden": "true" },
        h("p", { class: "theme-paper-sample-title" }, c.tr("paperSample")),
        h("p", { class: "theme-paper-sample-muted" }, c.tr("paperSampleMuted")),
      ),
      fields,
      h("div", { class: "theme-paper-actions" }, ink),
    ),
  );
}

/**
 * One control of the agent bar: an avatar the bar's tooltip names (bar-tip.ts, issue 1017). The
 * bar has no other form: Show names and its list are gone (ADR 0555).
 */
import { withTip } from "./bar-tip";
import { type Child, h, type Props } from "./dom";

/** One control of the bar. */
export interface BarEntry {
  /** The face's classes: `avatar` for an agent (round), `avatar local-avatar` or `space` (cornered). */
  face: string;
  /** What the face shows: an initial, a program's badge, a space's glyph, a count. */
  glyph: string;
  /** Drawn in the face instead of the glyph: an agent's picture, a program's mark (ADR 0232). */
  art?: () => Child;
  /** The button's own attributes: its key, its data, its name, its state. */
  attrs: Props;
  selected?: boolean;
  /** An endue agent that is turned off. */
  paused?: boolean;
  /** The avatar's tooltip lines (bar-tip.ts). */
  tip: () => readonly string[];
  onClick: () => void;
}

/** One control of the bar: its avatar. */
export function barControl(e: BarEntry): HTMLButtonElement {
  const marks = `${e.selected ? " is-selected" : ""}${e.paused ? " is-paused" : ""}`;
  const button = h(
    "button",
    { class: `icon-button ${e.face}${marks}`, type: "button", ...e.attrs, onClick: e.onClick },
    // Art fills the face itself, so a picture takes the avatar's corners; it hides itself from
    // screen readers (an empty alt, an aria-hidden mark), as the glyph's span does.
    e.art ? e.art() : h("span", { "aria-hidden": "true" }, e.glyph),
  );
  return withTip(button, e.tip);
}

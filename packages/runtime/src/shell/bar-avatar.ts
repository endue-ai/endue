/**
 * One control of the agent bar: an avatar the bar's tooltip names (bar-tip.ts, issue 1017). The
 * bar has no other form: Show names and its list are gone (ADR 0555). An agent called up on the
 * desk, its profile floating there (agent-floats.ts, ADR 0460), is on: a dot at the bar's inner
 * edge (chrome.css), its tooltip's last line and its description say so (issue 1220).
 */
import { withTip } from "./bar-tip";
import { type Child, h, type Props } from "./dom";
import type { DeskState } from "./state";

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
  /** The words for an agent that is on the desk, given only while it is. */
  onDesk?: string;
  /** The words for an agent with an answer the person has not seen yet (ADR 0796). */
  unread?: string;
  /** The avatar's tooltip lines (bar-tip.ts). */
  tip: () => readonly string[];
  onClick: () => void;
}

/** Whether the agent whose window `view` opens is called up on the desk: its profile floats. */
export const onDesk = (s: Pick<DeskState, "floats">, view: string) =>
  s.floats.some((f) => f.view === view);

/** One control of the bar: its avatar. */
export function barControl(e: BarEntry): HTMLButtonElement {
  const marks = `${e.selected ? " is-selected" : ""}${e.paused ? " is-paused" : ""}${e.onDesk ? " is-on-desk" : ""}${e.unread ? " has-unread" : ""}`;
  const button = h(
    "button",
    {
      class: `icon-button ${e.face}${marks}`,
      type: "button",
      ...e.attrs,
      "aria-description": [e.unread, e.onDesk].filter(Boolean).join(", ") || undefined,
      onClick: e.onClick,
    },
    // Art fills the face itself, so a picture takes the avatar's corners; it hides itself from
    // screen readers (an empty alt, an aria-hidden mark), as the glyph's span does.
    e.art ? e.art() : h("span", { "aria-hidden": "true" }, e.glyph),
  );
  const more = [e.unread, e.onDesk].filter((w): w is string => !!w);
  return withTip(button, more.length ? () => [...e.tip(), ...more] : e.tip);
}

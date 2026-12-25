// The attention presentation as DOM: what needs the person, the counting rules' entries in their
// order as cards, a line under them, then what the other rules keep (what runs). The cards' lines,
// reasons and buttons come from the element's decoration; this draws the title and the status.
import type { AttentionEntry, AttentionModel } from "../universal";
import { element } from "./base";
import { type Drawing, span, titleOf } from "./universal-draw";

/** A card's height once its list is windowed. */
export const CARD_ROW = 112;

function cards(entries: readonly AttentionEntry[], d: Drawing, label: string): HTMLElement {
  const list = element("div", { role: "list", class: "attention-list", "aria-label": label });
  const rows = entries.map((entry) => entry.row);
  const rules = new Map(entries.map((entry) => [entry.row.key, entry.rule]));
  const seen = new Set(entries.filter((entry) => entry.seen).map((entry) => entry.row.key));
  d.place(list, rows, CARD_ROW, (node, row) => {
    node.setAttribute("data-rule", rules.get(row.key) ?? "");
    if (seen.has(row.key)) node.setAttribute("data-seen", "");
    const title = span("entry-title", titleOf(row, d));
    if (title) node.append(title);
    if (row.author) node.append(agentOf(row.author));
  });
  return list;
}

/**
 * The agent of a card: two letters on a ring, then its name. The ring's parts name one of ten hues
 * the agent keeps, for the page to colour.
 */
function agentOf(name: string): HTMLElement {
  const agent = element("span", { class: "entry-agent" });
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 9973;
  const letters = name.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2) || name.slice(0, 2);
  const part = `agent-mark hue-${(hash % 10) + 1}`;
  const mark = element("span", { class: "entry-agent-mark", part, "aria-hidden": "true" });
  mark.textContent = letters;
  const label = element("span", { class: "entry-agent-name" });
  label.textContent = name;
  agent.append(mark, label);
  return agent;
}

/**
 * Needs you: the counting entries, or `empty` when none; then, after a rule, the others. `label`
 * names the lists for a screen reader.
 */
export function drawAttention(
  model: AttentionModel,
  d: Drawing,
  empty: string,
  label: { needs: string; rest: string },
): HTMLElement {
  const root = element("div", { class: "attention" });
  if (model.needs.length > 0) root.append(cards(model.needs, d, label.needs));
  else {
    const none = element("p", { class: "attention-empty", part: "empty" });
    none.textContent = empty;
    root.append(none);
  }
  if (model.rest.length > 0) {
    root.append(element("div", { role: "separator", class: "attention-rule" }));
    root.append(cards(model.rest, d, label.rest));
  }
  return root;
}

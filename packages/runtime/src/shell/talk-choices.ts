/**
 * The rows of the talk line's list (ADR 0729): what a row is, how it is drawn, and the rows `@`
 * lists, who the next line goes to. Eris first, then every agent the desk lists whose name holds the
 * words after the `@`. A pick makes the line go there and floats the agent, and the line stays open
 * for what to say. An agent the line cannot hand a line (`canTake`) says what a pick does instead:
 * it opens the agent's window, where the person writes to it. Her helpers' panel closes the rows, as
 * it closed the agents' menu the line had before.
 */
import { erisText } from "../eris/copy";
import { HELPERS } from "../eris/delegation";
import { erisOrb } from "../eris/orb";
import { runGesture } from "../gesture";
import { callAgent, chooseTalk } from "./agent-floats";
import { agentFace, agentLabel, agentOfView, openAgent, talkableAgents } from "./agent-ref";
import type { ShellCtx } from "./context";
import { h } from "./dom";
import { icon } from "./icons";
import { canTake, currentAddress, type TalkAddress } from "./talk-address";

/** One row of the list: what it says, what stands before and after its words, what a pick does. */
export interface Choice {
  label: string;
  /** What a pick does when it is not what the label says: said after it, muted. */
  detail?: string;
  /** The keys that run it without the list. */
  key?: string;
  /** What leads the row: an icon, Eris's orb or an agent's face. */
  lead?: () => Node;
  /** The row the line goes to now. */
  chosen?: boolean;
  /** A pick leaves the line open and empty, for what to say next. */
  stay?: boolean;
  run: () => void;
}

/** What marks the list as the agents': the first character of the line. */
export const AT = "@";

let orb: SVGSVGElement | undefined;
/** Eris's small orb, drawn once and copied: a row is drawn again with every key. */
export const erisLead = (): Node => {
  orb ??= erisOrb();
  return orb.cloneNode(true);
};
export const commandLead = (): Node => icon("terminal", 16);

/** The face of who a line goes to: the agent chosen, else Eris's orb. */
export function whoLead(ctx: Pick<ShellCtx, "store">, address: TalkAddress): () => Node {
  const ref = address.kind === "agent" ? agentOfView(address.view) : undefined;
  return ref ? () => agentFace(ctx.store.get(), ref, 16) : erisLead;
}

/** The brain Eris answers with, by its name (FT-01). */
function brainName(ctx: Pick<ShellCtx, "store" | "tr">): string {
  const { brain } = ctx.store.get();
  return ctx.tr(
    (brain.mode === "cloud" ? brain.answering : undefined) ??
      brain.brain ??
      (brain.mode === "local" ? "local" : "endue"),
  );
}

/** Who answers the next line, in words: the agent it goes to, else Eris's brain. */
export function whoAnswers(ctx: Pick<ShellCtx, "store" | "tr">): string {
  const s = ctx.store.get();
  const address = currentAddress(s);
  const ref = address.kind === "agent" ? agentOfView(address.view) : undefined;
  return ctx.tr("talkAnswers", { x: ref ? agentLabel(s, ref) : brainName(ctx) });
}

/** Who the next line can go to, for a line that starts with `@`; none for any other line. */
export function agentChoices(ctx: ShellCtx, text: string): Choice[] {
  if (!text.startsWith(AT)) return [];
  const s = ctx.store.get();
  const q = text.slice(AT.length).trim().toLowerCase();
  const named = (name: string) => name.toLowerCase().includes(q);
  const now = currentAddress(s);
  const eris: Choice = {
    label: ctx.tr("erisLabel"),
    detail: ctx.tr("talkAnswers", { x: brainName(ctx) }),
    lead: erisLead,
    chosen: now.kind === "eris",
    stay: true,
    run: () => chooseTalk(ctx, null),
  };
  const agents = talkableAgents(s).map((ref): Choice => {
    const label = agentLabel(s, ref);
    const lead = () => agentFace(s, ref, 16);
    if (!canTake(ref))
      return { label, lead, detail: ctx.tr("talkInWindow"), run: () => openAgent(ctx, ref) };
    const chosen = now.kind === "agent" && now.view === ref.view;
    return { label, lead, chosen, stay: true, run: () => callAgent(ctx, ref.view) };
  });
  const helpers: Choice = {
    label: erisText(s.lang, "helpers.show"),
    lead: commandLead,
    run: () => void runGesture(ctx.runtime, HELPERS),
  };
  return [eris, ...agents, helpers].filter((c) => named(c.label));
}

/** One row as the list's option `i`; `pick` runs on a press, before the field loses the caret. */
export function choiceRow(o: Choice, i: number, selected: boolean, pick: () => void): HTMLElement {
  return h(
    "li",
    {
      class: `composer-option${selected ? " is-selected" : ""}`,
      id: `composer-option-${i}`,
      role: "option",
      "aria-selected": String(selected),
      "aria-current": o.chosen ? "true" : null,
      onPointerdown: (e: Event) => {
        e.preventDefault();
        pick();
      },
    },
    o.lead ? h("span", { class: "composer-lead", "aria-hidden": "true" }, o.lead()) : null,
    h("span", { class: "composer-label" }, o.label),
    o.detail ? h("span", { class: "composer-detail" }, o.detail) : null,
    o.key ? h("kbd", { class: "kbd" }, o.key) : null,
  );
}

/** The line's Send button, hidden until the field holds words: `press` does what Enter does. */
export function sendControl(label: string, press: () => void): HTMLButtonElement {
  return h(
    "button",
    {
      class: "icon-button composer-send",
      type: "button",
      hidden: true,
      "aria-label": label,
      title: label,
      onClick: press,
    },
    icon("raise", 16),
  );
}

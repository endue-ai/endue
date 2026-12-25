/**
 * The head of an agent's window and the card a new chat starts on (ADR 0411): the side's toggle,
 * who the agent is with its presence, the window's tools (Find and Pinned, ADR 0750) and its Home
 * and Studio tabs; and, in an empty thread, the agent's card: its face, name, handle and role,
 * presence, description and what it is like.
 */
import type { StudioAgent } from "@endue-ai/bridge";
import type { ShellCtx } from "../../../shell/context";
import { type Child, h } from "../../../shell/dom";
import { icon } from "../../../shell/icons";
import { flipCard } from "../../../system/endue";
import { agentFront, dotOf } from "../model";
import { avatar, text } from "../parts";

export interface HeadOptions {
  id: string;
  /** The window's view, whose card flips to Studio. */
  view: string;
  agent: StudioAgent;
  /** Whether the side shows as a drawer, and the side's element id. */
  drawer: boolean;
  sideId: string;
  toggleSide(): void;
  /** The window's own tools, before its tabs. */
  tools: Child[];
}

export function threadHead(ctx: ShellCtx, o: HeadOptions): Child[] {
  const s = ctx.store.get();
  const front = agentFront(s.lang, o.agent, s.endue.facets[o.id], s.endue.conversations);
  const onStudio = s.endue.flipped.includes(o.view);
  const tab = (key: "home" | "studio", glyph: string, label: string) =>
    h(
      "button",
      {
        class: `segment thread-tab${(key === "studio") === onStudio ? " is-selected" : ""}`,
        type: "button",
        role: "tab",
        "data-tab": key,
        "data-key": `tab-${key}`,
        "aria-selected": (key === "studio") === onStudio ? "true" : "false",
        onClick: () => flipCard(ctx, o.view, key === "studio"),
      },
      icon(glyph, 14),
      h("span", { class: "thread-tab-label" }, label),
    );
  return [
    h(
      "button",
      {
        class: "icon-button thread-side-toggle",
        type: "button",
        "aria-label": text(ctx, "threadToggleSide"),
        "aria-expanded": o.drawer ? "true" : "false",
        "aria-controls": o.sideId,
        "data-action": "toggle-side",
        "data-key": "toggle-side",
        onClick: o.toggleSide,
      },
      icon("panel", 16),
    ),
    h(
      "span",
      { class: "thread-who" },
      avatar({
        initial: front.initial,
        colour: front.colour,
        size: "sm",
        picture: s.endue.pictures[o.id],
        working: front.presence === "working",
      }),
      front.presence === "working"
        ? null
        : h("span", {
            class: `dot ${dotOf(front.presence)} thread-who-dot`,
            "aria-hidden": "true",
          }),
      h("span", { class: "thread-name endue-title" }, front.name),
      h("span", { class: "thread-handle" }, front.handle),
    ),
    onStudio || !o.tools.length ? null : h("span", { class: "thread-head-tools" }, o.tools),
    h(
      "div",
      { class: "segmented thread-tabs", role: "tablist", "aria-label": text(ctx, "threadTabs") },
      tab("home", "chat", text(ctx, "threadHome")),
      tab("studio", "layers", text(ctx, "studio")),
    ),
  ];
}

/** The agent's card, where a new chat starts: who it is and what it is like. */
export function threadIntro(ctx: ShellCtx, id: string, agent: StudioAgent): HTMLElement {
  const s = ctx.store.get();
  const front = agentFront(s.lang, agent, s.endue.facets[id], s.endue.conversations);
  return h(
    "li",
    { class: "thread-intro" },
    avatar({
      initial: front.initial,
      colour: front.colour,
      size: "lg",
      picture: s.endue.pictures[id],
    }),
    h(
      "h2",
      { class: "endue-name" },
      h("span", { class: "endue-title" }, front.name),
      h("span", { class: "endue-badge" }, text(ctx, "badge")),
    ),
    h("p", { class: "endue-handle" }, [front.handle, front.role].filter(Boolean).join(" · ")),
    h(
      "p",
      { class: "endue-presence", "data-presence": front.presence },
      h("span", { class: `dot ${dotOf(front.presence)}`, "aria-hidden": "true" }),
      front.presenceLabel,
    ),
    front.description ? h("p", { class: "endue-desc" }, front.description) : null,
    front.chips.length
      ? h(
          "ul",
          { class: "endue-chips" },
          front.chips.map((chip) => h("li", { class: "tag" }, chip)),
        )
      : null,
    h("p", { class: "thread-note" }, text(ctx, "threadEmpty", { name: front.name })),
  );
}

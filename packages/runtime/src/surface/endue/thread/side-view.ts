/**
 * The side's own parts beyond FT-03's conversations (ADR 0411, FT-07, ADR 0741): the Routines and
 * Outputs tiles with their counts, each showing its list in the thread's place; the Chat, Channels
 * and Resources tabs; and the Topics section, each topic unfolding to its threads and "New thread",
 * a topic named in the side when the host makes one. Every list says when it is reading, empty or
 * could not be read.
 */

import type { StudioAgentsFacetsResult, StudioConversation, StudioOutputs } from "@endue-ai/bridge";
import type { ShellCtx } from "../../../shell/context";
import { type Child, h } from "../../../shell/dom";
import { icon } from "../../../shell/icons";
import type { Press } from "../../../system/endue-open";
import type { EndueKey } from "../copy";
import { text } from "../parts";
import { when } from "./model";
import {
  type List,
  outputsLine,
  type SideControl,
  type SidePanel,
  type SideTab,
} from "./side-lists";
import { routinesPanel } from "./side-routines";

export interface SideViewOptions {
  lists: SideControl;
  /** The outputs as the facets read them; undefined while they are read. */
  outputs: StudioOutputs | undefined;
  /** What Studio read of the agent, for the Resources tab; undefined while it is read. */
  facets: StudioAgentsFacetsResult | undefined;
  /** The agent's conversations in the store: which wait for the person. */
  conversations: StudioConversation[];
  /** A conversation's row in one section, as FT-03 draws a conversation. */
  row(c: StudioConversation, section: string): HTMLElement;
  newThread(topicId: string): void;
  /** Open the agent's page on endue.ai (outputs show there; topics are added there on an old host). */
  /** endue.ai's page for the agent: in the desk, or with ⌘ in the system browser (ADR 0774). */
  openWeb(press?: Press): void;
  /** Turn the window to Studio, where connectors and devices change. */
  openStudio(): void;
  /** Open a routine's page on endue.ai, or the page where one is made (ADR 0753). */
  openRoutines?(routineId?: string, press?: Press): void;
  /** The files the agent made, drawn in the Outputs panel (ADR 0753); else how many it made. */
  filesPart?(): Child[];
}

/** Reading, none, or could not be read with "Read again"; null when the list has rows. */
export function listState<T>(
  ctx: ShellCtx,
  list: List<T>,
  none: EndueKey,
  again: () => void,
): Child {
  if (list.state === "reading" && !list.items.length)
    return h(
      "div",
      { class: "thread-side-skeleton", role: "status", "aria-label": text(ctx, "sideReading") },
      [0, 1, 2].map(() => h("span", { class: "thread-skeleton" })),
    );
  if (list.state === "failed")
    return h(
      "div",
      { class: "thread-side-unread", role: "alert", "data-unread": "true" },
      h("p", {}, text(ctx, "sideUnread", { why: list.failure })),
      h(
        "button",
        { class: "btn btn-xs", type: "button", "data-action": "side-read-again", onClick: again },
        text(ctx, "sideReadAgain"),
      ),
    );
  if (!list.items.length)
    return h("p", { class: "thread-note", "data-none": "true" }, text(ctx, none));
  return null;
}

export function sideTabs(ctx: ShellCtx, lists: SideControl): HTMLElement {
  const now = lists.state().tab;
  const tab = (key: SideTab, label: EndueKey) =>
    h(
      "button",
      {
        class: `segment thread-side-tab${now === key ? " is-selected" : ""}`,
        type: "button",
        role: "tab",
        "data-side-tab": key,
        "data-key": `side-tab-${key}`,
        "aria-selected": now === key ? "true" : "false",
        onClick: () => lists.tab(key),
      },
      h("span", { class: "thread-side-tab-label" }, text(ctx, label)),
    );
  return h(
    "div",
    { class: "segmented thread-side-tabs", role: "tablist", "aria-label": text(ctx, "sideTabs") },
    tab("chat", "sideChat"),
    tab("channels", "sideChannels"),
    tab("resources", "sideResources"),
  );
}

/** Naming a topic in the side: its name, Create, and why it was not made. */
function topicForm(ctx: ShellCtx, lists: SideControl): Child {
  const naming = lists.state().naming;
  if (!naming) return null;
  const field = h("input", {
    class: "input thread-topic-name",
    type: "text",
    maxlength: "80",
    value: naming.name,
    placeholder: text(ctx, "sideTopicName"),
    "aria-label": text(ctx, "sideTopicName"),
    "data-key": "topic-name",
    ...(naming.busy ? { disabled: true } : {}),
    onInput: (e: Event) => lists.typeName((e.target as HTMLInputElement).value),
    onKeydown: (e: KeyboardEvent) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        void lists.createTopic();
      } else if (e.key === "Escape") {
        e.preventDefault();
        lists.naming(false);
      }
    },
  });
  // The field takes the focus once, when naming starts.
  if (naming.focus)
    queueMicrotask(() => {
      if (!field.isConnected) return;
      field.focus();
      lists.typeName(field.value);
    });
  return h(
    "form",
    {
      class: "thread-topic-form",
      "data-form": "topic",
      onSubmit: (e: Event) => {
        e.preventDefault();
        void lists.createTopic();
      },
    },
    field,
    h(
      "button",
      {
        class: "btn btn-xs btn-primary",
        type: "submit",
        "data-action": "create-topic",
        ...(naming.busy ? { disabled: true } : {}),
      },
      text(ctx, "sideTopicSubmit"),
    ),
    naming.failure
      ? h(
          "p",
          { class: "thread-side-failed", role: "alert" },
          text(ctx, "sideTopicFailed", { why: naming.failure }),
        )
      : null,
  );
}

export function topicsSection(ctx: ShellCtx, o: SideViewOptions): HTMLElement {
  const s = o.lists.state();
  const topics = s.topics;
  const lang = ctx.store.get().lang;
  const topicRow = (t: (typeof topics.items)[number]) => {
    const open = s.unfolded.includes(t.id);
    const threads = s.threads[t.id];
    return h(
      "li",
      { "data-topic": t.id },
      h(
        "button",
        {
          class: "menu-item thread-side-row thread-topic",
          type: "button",
          "aria-expanded": open ? "true" : "false",
          "data-key": `topic-${t.id}`,
          onClick: () => o.lists.unfold(t.id),
        },
        h("span", { class: "thread-chevron", "aria-hidden": "true" }, icon("chevron-down", 12)),
        h(
          "span",
          { class: "thread-side-text" },
          h("span", { class: "thread-side-title" }, `# ${t.name}`),
        ),
        t.lastActivityAt
          ? h(
              "time",
              { class: "thread-side-time", datetime: t.lastActivityAt },
              when(lang, t.lastActivityAt, ctx.wall()),
            )
          : null,
      ),
      open && threads
        ? h(
            "ul",
            { class: "thread-side-list thread-topic-threads" },
            threads.items.map((c) => o.row(c, `topic-${t.id}`)),
            h(
              "li",
              {},
              listState(ctx, threads, "sideNoThreads", () => o.lists.unfold(t.id)),
            ),
            h(
              "li",
              {},
              h(
                "button",
                {
                  class: "menu-item thread-side-row thread-new-thread",
                  type: "button",
                  "data-action": "new-thread",
                  "data-key": `new-thread-${t.id}`,
                  onClick: () => o.newThread(t.id),
                },
                icon("plus", 12),
                h("span", { class: "thread-side-title" }, text(ctx, "sideNewThread")),
              ),
            ),
          )
        : null,
    );
  };
  return h(
    "section",
    { class: "thread-side-section", "data-section": "topics" },
    h(
      "div",
      { class: "thread-side-headrow" },
      h("h3", { class: "thread-side-heading" }, text(ctx, "sideTopics")),
      topics.state === "read"
        ? h("span", { class: "thread-side-count", "data-count": "topics" }, String(topics.total))
        : null,
      h(
        "button",
        {
          class: "add-button thread-side-add",
          type: "button",
          "aria-label": text(ctx, o.lists.edits ? "sideTopicCreate" : "sideAddTopic"),
          "data-action": "add-topic",
          ...(o.lists.edits ? { "aria-expanded": s.naming ? "true" : "false" } : {}),
          onClick: (e: MouseEvent) => (o.lists.edits ? o.lists.naming(!s.naming) : o.openWeb(e)),
        },
        icon("plus", 12),
      ),
    ),
    topicForm(ctx, o.lists),
    h("ul", { class: "thread-side-list" }, topics.items.map(topicRow)),
    listState(ctx, topics, "sideNoTopics", o.lists.again),
  );
}

/** The enabled routines whose last run failed: the Routines tile says so, and so does "Needs you". */
export function failingRoutines(lists: SideControl) {
  return lists.state().routines.items.filter((r) => r.enabled && r.lastRunStatus === "failed");
}

/** The Routines and Outputs tiles, as endue.ai's: the routines on, the outputs made, what failed. */
export function sideTiles(ctx: ShellCtx, o: SideViewOptions): HTMLElement {
  const s = o.lists.state();
  const failing = failingRoutines(o.lists).length;
  const count = (panel: SidePanel) => {
    if (panel === "outputs") return o.outputs ? String(o.outputs.count) : "";
    return s.routines.state === "read"
      ? String(s.routines.items.filter((r) => r.enabled).length)
      : "";
  };
  const tile = (panel: SidePanel, glyph: string, label: EndueKey) =>
    h(
      "button",
      {
        class: `menu-item thread-tile${s.panel === panel ? " is-selected" : ""}`,
        type: "button",
        "data-panel": panel,
        "data-key": `panel-${panel}`,
        ...(s.panel === panel ? { "aria-current": "true" } : {}),
        onClick: () => o.lists.show(s.panel === panel ? undefined : panel),
      },
      icon(glyph, 14),
      h("span", { class: "thread-side-title" }, text(ctx, label)),
      panel === "routines" && failing
        ? h(
            "span",
            { class: "thread-tile-failed", "data-failing": "routines" },
            text(ctx, "sideRoutinesFailed", { n: failing }),
          )
        : null,
      h("span", { class: "thread-side-count", "data-count": panel }, count(panel)),
    );
  return h(
    "div",
    { class: "thread-tiles", "data-section": "tiles" },
    tile("routines", "clock", "sideRoutines"),
    tile("outputs", "layers", "sideOutputs"),
  );
}

/** The list a tile shows in the thread's place, with the way back. */
export function sidePanel(
  ctx: ShellCtx,
  o: Pick<SideViewOptions, "lists" | "outputs" | "openWeb" | "openRoutines" | "filesPart">,
): Child[] {
  const s = o.lists.state();
  const lang = ctx.store.get().lang;
  const at = ctx.wall();
  const back = h(
    "button",
    {
      class: "btn btn-xs thread-panel-back",
      type: "button",
      "data-action": "panel-back",
      onClick: () => o.lists.show(undefined),
    },
    text(ctx, "sideBack"),
  );
  if (s.panel === "routines")
    return [
      back,
      h("h2", { class: "thread-panel-title" }, text(ctx, "sideRoutines")),
      ...routinesPanel(ctx, {
        routines: s.routines,
        changes: o.lists.routineChanges,
        ...(o.openRoutines ? { open: o.openRoutines } : {}),
      }),
      listState(ctx, s.routines, "sideNoRoutines", o.lists.again),
    ];
  // The files the agent made, as the inspector lists them (ADR 0753); else how many.
  if (o.filesPart)
    return [
      back,
      h("h2", { class: "thread-panel-title" }, text(ctx, "sideOutputs")),
      h("div", { class: "thread-panel-files", "data-list": "files" }, o.filesPart()),
    ];
  const outputs = o.outputs;
  return [
    back,
    h("h2", { class: "thread-panel-title" }, text(ctx, "sideOutputs")),
    outputs && outputs.count > 0
      ? h(
          "div",
          { class: "thread-panel-row", "data-list": "outputs" },
          h("span", { class: "thread-side-title" }, outputsLine(lang, outputs, at)),
          h(
            "button",
            {
              class: "btn btn-xs",
              type: "button",
              "data-action": "open-outputs",
              onClick: o.openWeb,
            },
            text(ctx, "sideOpenOutputs"),
          ),
        )
      : h("p", { class: "thread-note", "data-none": "true" }, text(ctx, "sideNoOutputs")),
  ];
}

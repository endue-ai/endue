/**
 * The side's three tabs as endue.ai's sidebar draws them (ADR 0741). Chat: "Needs you" when a
 * conversation waits for the person or a routine failed, then Running, Topics, Pinned, Recent and the
 * folded Archive. Channels: what came in from outside, by channel, then Live visitors, API and MCP.
 * Resources: the agent's connectors and devices, changed in Studio. A row's menu pins it or puts it
 * away.
 */
import type { StudioConversation } from "@endue-ai/bridge";
import type { ShellCtx } from "../../../shell/context";
import { type Child, h } from "../../../shell/dom";
import { icon } from "../../../shell/icons";
import type { EndueKey } from "../copy";
import { text } from "../parts";
import type { List, SideControl } from "./side-lists";
import { failingRoutines, listState, type SideViewOptions, topicsSection } from "./side-view";

type Rows = StudioConversation[];

/** A section of rows under its heading; nothing when it has none and says nothing. */
function section(
  o: SideViewOptions,
  key: string,
  heading: Child,
  rows: Rows,
  state?: Child,
): Child {
  if (!rows.length && !state) return null;
  return h(
    "section",
    { class: "thread-side-section", "data-section": key },
    heading,
    rows.length
      ? h(
          "ul",
          { class: "thread-side-list" },
          rows.map((c) => o.row(c, key)),
        )
      : null,
    state ?? null,
  );
}

const heading = (ctx: ShellCtx, label: EndueKey, count?: number) =>
  h(
    "div",
    { class: "thread-side-headrow" },
    h("h3", { class: "thread-side-heading" }, text(ctx, label)),
    count ? h("span", { class: "thread-side-count" }, String(count)) : null,
  );

const items = (list: List<StudioConversation> | undefined): Rows => list?.items ?? [];

/**
 * A list that could not be read says so; one still reading its first page shows its skeleton, unless
 * it stands only when it has rows (`quiet`).
 */
const unread = (
  ctx: ShellCtx,
  list: List<StudioConversation> | undefined,
  again: () => void,
  quiet = false,
) =>
  list && (list.state === "failed" || (!quiet && list.state === "reading" && !list.items.length))
    ? listState(ctx, list, "sideNoThreads", again)
    : null;

/** "Needs you": the conversations waiting for the person, and the routines whose last run failed. */
function inbox(ctx: ShellCtx, o: SideViewOptions, waiting: Rows): Child {
  const failing = failingRoutines(o.lists);
  if (!waiting.length && !failing.length) return null;
  return h(
    "section",
    { class: "thread-side-section thread-inbox", "data-section": "inbox" },
    h(
      "div",
      { class: "thread-side-headrow" },
      icon("bell", 12),
      h("h3", { class: "thread-side-heading" }, text(ctx, "sideInbox")),
      h("span", { class: "thread-side-count" }, String(waiting.length + failing.length)),
    ),
    h(
      "ul",
      { class: "thread-side-list" },
      waiting.map((c) => o.row(c, "inbox")),
      failing.map((r) =>
        h(
          "li",
          { "data-failing-routine": r.id },
          h(
            "button",
            {
              class: "menu-item thread-side-row",
              type: "button",
              "data-key": `inbox-routine-${r.id}`,
              onClick: () => o.lists.show("routines"),
            },
            icon("clock", 12),
            h(
              "span",
              { class: "thread-side-text" },
              h("span", { class: "thread-side-title" }, r.name),
            ),
            h("span", { class: "tag thread-tile-failed" }, text(ctx, "sideInboxFailed")),
          ),
        ),
      ),
    ),
  );
}

/** Chat: what needs the person, what runs, the topics, the pinned, the recent and the archive. */
export function chatTab(ctx: ShellCtx, o: SideViewOptions, agentId: string): Child[] {
  const s = o.lists.state();
  const sections = s.sections;
  const waiting = o.conversations.filter(
    (c) => c.agentId === agentId && c.awaitingInput && c.status === "active",
  );
  const waits = new Set(waiting.map((c) => c.id));
  const topics = new Set(s.topics.items.map((t) => t.id));
  const running = items(sections.running).filter((c) => !waits.has(c.id));
  const pinned = items(sections.pinned).filter(
    (c) => !waits.has(c.id) && !(c.topicId && topics.has(c.topicId)),
  );
  const pins = new Set(items(sections.pinned).map((c) => c.id));
  const recent = items(sections.recent).filter(
    (c) =>
      (c.source ?? "chat") === "chat" &&
      !c.pinnedAt &&
      !pins.has(c.id) &&
      !waits.has(c.id) &&
      !c.topicId,
  );
  const archived = sections.archived;
  return [
    s.rowFailure
      ? h(
          "p",
          { class: "thread-side-failed", role: "alert" },
          text(ctx, "sideRowFailed", { why: s.rowFailure }),
        )
      : null,
    inbox(ctx, o, waiting),
    section(o, "running", heading(ctx, "sideRunning", running.length), running),
    topicsSection(ctx, o),
    section(
      o,
      "pinned",
      heading(ctx, "sidePinned"),
      pinned,
      unread(ctx, sections.pinned, o.lists.again, true),
    ),
    section(
      o,
      "recent",
      heading(ctx, "sideRecent"),
      recent,
      unread(ctx, sections.recent, o.lists.again) ??
        (sections.recent?.state === "read" && !recent.length
          ? h(
              "p",
              { class: "thread-note", "data-none": "true" },
              text(ctx, "threadNoConversations"),
            )
          : null),
    ),
    h(
      "section",
      { class: "thread-side-section", "data-section": "archived" },
      h(
        "button",
        {
          class: "menu-item thread-side-row thread-archive-head",
          type: "button",
          "aria-expanded": s.archiveOpen ? "true" : "false",
          "data-action": "fold-archive",
          "data-key": "fold-archive",
          onClick: () => o.lists.foldArchive(),
        },
        h("span", { class: "thread-chevron", "aria-hidden": "true" }, icon("chevron-down", 12)),
        h("span", { class: "thread-side-title" }, text(ctx, "sideArchive")),
        archived?.state === "read"
          ? h(
              "span",
              { class: "thread-side-count", "data-count": "archived" },
              String(archived.total),
            )
          : null,
      ),
      s.archiveOpen
        ? [
            h(
              "ul",
              { class: "thread-side-list" },
              items(archived).map((c) => o.row(c, "archived")),
            ),
            archived ? listState(ctx, archived, "sideNoThreads", o.lists.again) : null,
          ]
        : null,
    ),
  ];
}

/** A channel's provider as a heading: slack is Slack. */
const provider = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/** Channels: what came in from outside, one group per channel, then Live visitors, API and MCP. */
export function outsideTab(ctx: ShellCtx, o: SideViewOptions): Child[] {
  const sections = o.lists.state().sections;
  const byChannel = new Map<string, Rows>();
  for (const c of items(sections.channel)) {
    const key = c.channel?.provider ?? "";
    byChannel.set(key, [...(byChannel.get(key) ?? []), c]);
  }
  const groups: Child[] = [
    [...byChannel].map(([name, rows]) =>
      section(
        o,
        `channel-${name || "other"}`,
        h(
          "h3",
          { class: "thread-side-heading" },
          name ? provider(name) : text(ctx, "sideGroupChannels"),
        ),
        rows,
      ),
    ),
    section(o, "live", heading(ctx, "sideGroupLive"), items(sections.live)),
    section(o, "api", heading(ctx, "sideGroupApi"), items(sections.api)),
    section(o, "mcp", heading(ctx, "sideGroupMcp"), items(sections.mcp)),
  ];
  const lists = (["channel", "live", "api", "mcp"] as const).map((k) => sections[k]);
  const failed = lists.find((l) => l?.state === "failed");
  if (failed) groups.push(listState(ctx, failed, "sideNoThreads", o.lists.again));
  else if (lists.some((l) => !l || (l.state === "reading" && !l.items.length)))
    groups.push(
      listState(
        ctx,
        { state: "reading", items: [], total: 0, failure: "" },
        "sideNoThreads",
        o.lists.again,
      ),
    );
  else if (lists.every((l) => !l?.items.length))
    groups.push(
      h("p", { class: "thread-note", "data-none": "true" }, text(ctx, "sideChannelsEmpty")),
    );
  return groups;
}

/** Resources: the agent's connectors and devices as Studio read them, changed in Studio. */
export function resourcesTab(ctx: ShellCtx, o: SideViewOptions): Child[] {
  const f = o.facets;
  if (!f)
    return [
      listState(
        ctx,
        { state: "reading", items: [], total: 0, failure: "" },
        "sideResourcesEmpty",
        o.lists.again,
      ),
    ];
  const resource = (key: string, glyph: string, name: string, on: boolean) =>
    h(
      "li",
      { class: "thread-resource", "data-resource": key },
      icon(glyph, 14),
      h("span", { class: "thread-side-title" }, name),
      h("span", { class: `dot ${on ? "dot-success" : "dot-idle"}`, "aria-hidden": "true" }),
    );
  const connectors = f.connectors.map((c) =>
    resource(`connector-${c.id}`, "link", c.name || c.type || c.connectionId, c.enabled),
  );
  const devices = f.devices.map((d) => resource(`device-${d.id}`, "device", d.name, true));
  return [
    connectors.length
      ? h(
          "section",
          { class: "thread-side-section", "data-section": "connectors" },
          heading(ctx, "sideConnectors", connectors.length),
          h("ul", { class: "thread-side-list" }, connectors),
        )
      : null,
    devices.length
      ? h(
          "section",
          { class: "thread-side-section", "data-section": "devices" },
          heading(ctx, "sideDevices", devices.length),
          h("ul", { class: "thread-side-list" }, devices),
        )
      : null,
    connectors.length + devices.length
      ? null
      : h("p", { class: "thread-note", "data-none": "true" }, text(ctx, "sideResourcesEmpty")),
    h(
      "button",
      {
        class: "btn btn-xs thread-side-manage",
        type: "button",
        "data-action": "open-studio-resources",
        onClick: o.openStudio,
      },
      text(ctx, "sideOpenStudio"),
    ),
  ];
}

/** A row's "⋯": pin or unpin, put away or bring back. */
export function rowMenu(
  ctx: ShellCtx,
  c: StudioConversation,
  section: string,
  lists: SideControl,
): HTMLElement {
  const open = lists.state().menu === `${section}:${c.id}`;
  const pinned = !!c.pinnedAt;
  const archived = c.status === "archived";
  const item = (action: string, label: EndueKey, change: () => void) =>
    h(
      "button",
      {
        class: "menu-item",
        type: "button",
        role: "menuitem",
        "data-action": action,
        "data-key": `${section}-${action}-${c.id}`,
        onClick: change,
      },
      text(ctx, label),
    );
  return h(
    "div",
    { class: "thread-row-tools" },
    h(
      "button",
      {
        class: "icon-button thread-row-more",
        type: "button",
        "aria-haspopup": "menu",
        "aria-expanded": open ? "true" : "false",
        "aria-label": text(ctx, "sideRowMenu"),
        "data-action": "row-menu",
        "data-key": `${section}-row-menu-${c.id}`,
        onClick: () => lists.menu(open ? undefined : `${section}:${c.id}`),
      },
      icon("more", 14),
    ),
    open
      ? h(
          "div",
          {
            class: "thread-menu thread-row-menu",
            role: "menu",
            onKeydown: (e: KeyboardEvent) => {
              if (e.key === "Escape") lists.menu(undefined);
            },
          },
          archived
            ? null
            : item(
                "row-pin",
                pinned ? "sideUnpin" : "sidePin",
                () => void lists.change(c.id, { pinned: !pinned }),
              ),
          item(
            "row-archive",
            archived ? "sideUnarchive" : "sideArchiveRow",
            () => void lists.change(c.id, { archived: !archived }),
          ),
        )
      : null,
  );
}

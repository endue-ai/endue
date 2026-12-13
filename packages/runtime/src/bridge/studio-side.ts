/**
 * The side of an agent's window on the browser stub (ADR 0411, FT-07, ADR 0741; fixtures and the dev
 * page, never shipped): the agents' topics, each topic's threads, the agents' routines and the
 * conversations that came in from outside or were put away, as the core's studio.topics.list,
 * studio.routines.list and studio.conversations.list's `topicId` and `section` answer; a topic made by
 * its name and a conversation pinned or put away. Only what a row shows is held: no routine prompt,
 * webhook address or run history. A test can make a method fail (`failing`) to see each list say so.
 */
import {
  StubError,
  type StubHandlers,
  type StudioConversation,
  type StudioRoutine,
  type StudioSideSection,
  type StudioTopic,
} from "@endue-ai/bridge";
import { sampleAgentId as AG } from "./studio-fixtures";

type SideMethod =
  | "studio.topics.list"
  | "studio.topics.create"
  | "studio.routines.list"
  | "studio.routines.update"
  | "studio.routines.run"
  | "studio.routines.remove"
  | "studio.conversations.list"
  | "studio.conversations.update";

export interface StudioSide {
  /** Topics by agent id, the most recently active first; tests edit them in place. */
  topics: Record<string, StudioTopic[]>;
  /** Routines by agent id; tests edit them in place. */
  routines: Record<string, StudioRoutine[]>;
  /** The routines whose run started now is still going (ADR 0753); tests clear it. */
  running: string[];
  /** The topics' threads (conversations with a `topicId`), apart from the recent ones. */
  threads: StudioConversation[];
  /** Conversations from outside, pinned or put away, apart from the recent ones. */
  others: StudioConversation[];
  /** Methods that fail with this message until cleared. */
  failing: Partial<Record<SideMethod, string>>;
  /**
   * Which lists were read, oldest first: `topics:<agent>`, `threads:<topic>`, `routines:<agent>`,
   * `section:<section>`.
   */
  reads: string[];
}

const iso = (epoch: number, minutesAgo: number) =>
  new Date(epoch - minutesAgo * 60_000).toISOString().replace(/\.\d{3}Z$/, "Z");

function thread(
  epoch: number,
  n: number,
  topicId: string,
  title: string,
  ago: number,
): StudioConversation {
  return {
    id: `cnv_topic${n}`,
    agentId: AG(1),
    topicId,
    title,
    status: "active",
    messageCount: 4,
    lastMessageAt: iso(epoch, ago),
    lastMessagePreview: "Here is where it stands.",
    lastRunStatus: "completed",
    activity: "done",
    createdAt: iso(epoch, ago + 60),
    updatedAt: iso(epoch, ago),
  };
}

/** A conversation of the first sample agent's that is not among the recent ones. */
function other(
  epoch: number,
  n: number,
  title: string,
  ago: number,
  extra: Partial<StudioConversation>,
): StudioConversation {
  return {
    id: `cnv_other${n}`,
    agentId: AG(1),
    title,
    status: "active",
    messageCount: 3,
    lastMessageAt: iso(epoch, ago),
    lastRunStatus: "completed",
    activity: "done",
    createdAt: iso(epoch, ago + 30),
    updatedAt: iso(epoch, ago),
    ...extra,
  };
}

/**
 * Two topics, three routines, a pinned and a put-away conversation, and one each from Slack, endue
 * Live and MCP for the first sample agent; the others have none.
 */
export function sampleSide(epoch: number): StudioSide {
  const others = [
    other(epoch, 1, "Trip to Lisbon", 300, { pinnedAt: iso(epoch, 290), source: "chat" }),
    other(epoch, 2, "Old invoices", 9 * 24 * 60, { status: "archived", source: "chat" }),
    other(epoch, 3, "#sales", 45, {
      source: "channel",
      channel: { provider: "slack", name: "#sales" },
    }),
    other(epoch, 4, "Visitor from Lisbon", 70, { source: "live" }),
    other(epoch, 5, "From an editor", 400, { source: "mcp" }),
  ];
  const threads = [
    thread(epoch, 1, "tp_launch", "Pricing page copy", 20),
    thread(epoch, 2, "tp_launch", "Launch checklist", 95),
    thread(epoch, 3, "tp_weekly", "Week 47 review", 2 * 24 * 60),
  ];
  return {
    topics: {
      [AG(1)]: [
        {
          id: "tp_launch",
          name: "launch-plan",
          threadCount: 2,
          lastActivityAt: iso(epoch, 20),
          mainConversationId: "cnv_topic1",
        },
        {
          id: "tp_weekly",
          name: "weekly-review",
          threadCount: 1,
          lastActivityAt: iso(epoch, 2880),
        },
      ],
    },
    routines: {
      [AG(1)]: [
        {
          id: "rt_brief",
          name: "Morning brief",
          enabled: true,
          trigger: { kind: "schedule", text: "Every weekday at 9:00" },
          lastRunAt: iso(epoch, 180),
          lastRunStatus: "completed",
        },
        { id: "rt_lead", name: "New lead", enabled: true, trigger: { kind: "webhook" } },
        {
          id: "rt_digest",
          name: "Weekly digest",
          enabled: false,
          trigger: { kind: "schedule", text: "Every Monday at 8:00" },
          lastRunAt: iso(epoch, 6 * 24 * 60),
          lastRunStatus: "failed",
        },
      ],
    },
    running: [],
    threads,
    others,
    failing: {},
    reads: [],
  };
}

/**
 * studio.topics.list, studio.topics.create, studio.routines.list and studio.conversations.update over
 * `side` and the recent `conversations`, behind the stub's gate; the last two only for the shell.
 */
export function sideHandlers(
  side: StudioSide,
  conversations: StudioConversation[],
  gate: (caller: string | undefined) => void,
  at: () => string,
): StubHandlers {
  const shell = (caller: string | undefined) => {
    gate(caller);
    if (caller !== "desk") throw new StubError("permission_denied", "only the shell changes this");
  };
  return {
    "studio.topics.create": ({ agentId, name }, caller) => {
      shell(caller);
      fail(side, "studio.topics.create");
      const topic: StudioTopic = {
        id: `tp_made${Object.values(side.topics).flat().length + 1}`,
        name: name.trim(),
        threadCount: 0,
        lastActivityAt: at(),
      };
      side.topics[agentId] = [topic, ...(side.topics[agentId] ?? [])];
      return { topic: structuredClone(topic) };
    },
    "studio.conversations.update": ({ conversationId, pinned, archived, title }, caller) => {
      shell(caller);
      if ([pinned, archived, title].filter((v) => v !== undefined).length !== 1)
        throw new StubError(
          "invalid_params",
          "Change one thing at a time: pinned, archived or the name.",
        );
      fail(side, "studio.conversations.update");
      const rows = [...conversations, ...side.threads, ...side.others].filter(
        (c) => c.id === conversationId,
      );
      if (!rows.length) throw new StubError("not_found", "no such conversation");
      for (const c of rows) {
        if (pinned === true) c.pinnedAt = at();
        if (pinned === false) delete c.pinnedAt;
        if (archived !== undefined) c.status = archived ? "archived" : "active";
        if (title !== undefined) c.title = title.trim();
      }
      return { updated: true };
    },
    "studio.topics.list": ({ agentId }, caller) => {
      gate(caller);
      side.reads.push(`topics:${agentId}`);
      fail(side, "studio.topics.list");
      return { topics: structuredClone(side.topics[agentId] ?? []) };
    },
    "studio.routines.list": ({ agentId, page, limit }, caller) => {
      gate(caller);
      side.reads.push(`routines:${agentId}`);
      fail(side, "studio.routines.list");
      const all = side.routines[agentId] ?? [];
      const size = Math.min(Math.max(limit ?? 20, 1), 100);
      const at = (Math.max(page ?? 1, 1) - 1) * size;
      return { routines: structuredClone(all.slice(at, at + size)), total: all.length };
    },
  };
}

/** A topic's threads: the recent conversations in it (a new thread lands there) and the held ones. */
export function topicThreads(
  side: StudioSide,
  conversations: StudioConversation[],
  topicId: string,
): StudioConversation[] {
  side.reads.push(`threads:${topicId}`);
  fail(side, "studio.conversations.list");
  const known = new Set<string>();
  return [...conversations, ...side.threads]
    .filter((c) => c.topicId === topicId && !known.has(c.id) && known.add(c.id))
    .sort((a, b) => (b.lastMessageAt ?? b.updatedAt).localeCompare(a.lastMessageAt ?? a.updatedAt));
}

/** One section of an agent's side, as the core reads it with endue.ai's filters (ADR 0741). */
export function sectionOf(
  side: StudioSide,
  conversations: StudioConversation[],
  section: StudioSideSection,
): StudioConversation[] {
  side.reads.push(`section:${section}`);
  fail(side, "studio.conversations.list");
  const known = new Set<string>();
  const all = [...conversations, ...side.threads, ...side.others].filter(
    (c) => !known.has(c.id) && known.add(c.id) && c.status !== "deleted",
  );
  const live = (c: StudioConversation) => c.status === "active";
  const from = (c: StudioConversation) => c.source ?? "chat";
  const match: Record<StudioSideSection, (c: StudioConversation) => boolean> = {
    running: (c) => live(c) && c.lastRunStatus === "running",
    pinned: (c) => live(c) && !!c.pinnedAt,
    recent: (c) => live(c) && !c.topicId,
    archived: (c) => c.status === "archived",
    channel: (c) => live(c) && from(c) === "channel",
    live: (c) => live(c) && from(c) === "live",
    api: (c) => live(c) && from(c) === "api",
    mcp: (c) => live(c) && from(c) === "mcp",
  };
  return all
    .filter(match[section])
    .sort((a, b) => (b.lastMessageAt ?? b.updatedAt).localeCompare(a.lastMessageAt ?? a.updatedAt));
}

function fail(side: StudioSide, method: SideMethod) {
  const message = side.failing[method];
  if (message) throw new StubError("io_error", message);
}

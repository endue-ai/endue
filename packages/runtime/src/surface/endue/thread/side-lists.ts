/**
 * What the side of an agent's window reads beyond the store's conversations (ADR 0411, FT-07, ADR
 * 0741): the agent's topics, a topic's threads when it is unfolded (not before), and its routines;
 * the sections endue.ai's sidebar reads (running, pinned, recent and, unfolded, the archive; on
 * Channels what came in from outside); which side tab is shown; which list stands in the thread's
 * place; a topic being named and a row's open menu. Each list is reading, read or could not be read,
 * and everything is read again by "Read again" or when the window gets the focus five minutes after
 * the last read. The words of a routine's trigger and last run, and of the outputs line, are here
 * too, so the view only draws.
 */
import type {
  StudioConversation,
  StudioOutputs,
  StudioRoutine,
  StudioSideSection,
  StudioTopic,
} from "@endue-ai/bridge";
import type { SideChange, StudioSideBridge } from "../../../bridge/types";
import type { Lang } from "../../../shell/copy";
import { endueText } from "../copy";
import { when } from "./model";

/** How long a read stands before the focus reads it again. */
export const STALE = 5 * 60_000;
/** The Chat tab's sections, read when the side opens; the archive is read when it unfolds. */
const CHAT: StudioSideSection[] = ["running", "pinned", "recent"];
/** The Channels tab's sections, read when the tab is first shown. */
export const OUTSIDE: StudioSideSection[] = ["channel", "live", "api", "mcp"];

export interface List<T> {
  state: "reading" | "read" | "failed";
  items: T[];
  total: number;
  failure: string;
}

export type SideTab = "chat" | "channels" | "resources";
export type SidePanel = "routines" | "outputs";

/** A topic being named in the side, before endue AI makes it. */
export interface Naming {
  name: string;
  busy: boolean;
  failure: string;
  /** The field takes the focus when drawn: naming has just started. */
  focus: boolean;
}

export interface SideState {
  tab: SideTab;
  topics: List<StudioTopic>;
  routines: List<StudioRoutine>;
  threads: Record<string, List<StudioConversation>>;
  unfolded: string[];
  /** The list shown in the thread's place, from a tile. */
  panel?: SidePanel;
  /** The sections endue.ai's sidebar reads, once read (ADR 0741). */
  sections: Partial<Record<StudioSideSection, List<StudioConversation>>>;
  archiveOpen: boolean;
  naming?: Naming;
  /** The row whose menu is open, as `<section>:<conversation id>`. */
  menu?: string;
  /** Why the last pin or archive did not go through; empty when it did. */
  rowFailure: string;
}

export interface SideControl {
  state(): SideState;
  /** Whether the host reads endue.ai's sections; without them the store's conversations stand. */
  readonly sections: boolean;
  /** Whether a topic, a pin and the archive change here; else endue.ai adds a topic. */
  readonly edits: boolean;
  tab(tab: SideTab): void;
  /** Fold or unfold a topic; unfolding reads its threads the first time. */
  unfold(topicId: string): void;
  show(panel: SidePanel | undefined): void;
  /** Fold or unfold the archive; unfolding reads it the first time. */
  foldArchive(): void;
  /** Start naming a topic, or stop (`false`). */
  naming(on: boolean): void;
  /** The name as the person types it, in a field that has the focus; nothing is drawn again. */
  typeName(name: string): void;
  /** Make the named topic; it unfolds when made. */
  createTopic(): Promise<void>;
  /** Open a row's menu (`<section>:<conversation id>`), or close it (undefined). */
  menu(row: string | undefined): void;
  /** Pin, unpin, put away or bring back a conversation, then read the sections again. */
  change(conversationId: string, change: SideChange): Promise<void>;
  /** Read every list again ("Read again"). */
  again(): void;
  /** The window got the focus: read again if the last read is five minutes old. */
  focused(): void;
  /** A new conversation was made, in `topicId` or outside topics: read what shows it again. */
  made(topicId: string | undefined): void;
  /** The agent's conversations changed in the store (`seen` says how): read the sections again. */
  noticed(seen: string): void;
  dispose(): void;
}

const reading = <T>(): List<T> => ({ state: "reading", items: [], total: 0, failure: "" });
const why = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));

export function sideControl(
  bridge: StudioSideBridge | undefined,
  agentId: string,
  now: () => number,
  changed: () => void,
): SideControl {
  let s: SideState = {
    tab: "chat",
    topics: reading(),
    routines: reading(),
    threads: {},
    unfolded: [],
    sections: {},
    archiveOpen: false,
    rowFailure: "",
  };
  let readAt = 0;
  let disposed = false;
  let seenBefore: string | undefined;
  /** The first reads start before the window has drawn; it draws their reading state itself. */
  let started = false;
  const set = (next: Partial<SideState>) => {
    s = { ...s, ...next };
    if (started && !disposed) changed();
  };
  const sectioned = !!bridge?.section;

  async function readTopics() {
    if (!bridge) return;
    set({ topics: { ...reading<StudioTopic>(), items: s.topics.items } });
    const next: List<StudioTopic> = await bridge.topics(agentId).then(
      (items) => ({ state: "read", items, total: items.length, failure: "" }),
      (reason) => ({ state: "failed", items: [], total: 0, failure: why(reason) }),
    );
    set({ topics: next });
  }

  async function readRoutines() {
    if (!bridge) return;
    set({ routines: { ...reading<StudioRoutine>(), items: s.routines.items } });
    const next: List<StudioRoutine> = await bridge.routines(agentId).then(
      (page) => ({ state: "read", items: page.routines, total: page.total, failure: "" }),
      (reason) => ({ state: "failed", items: [], total: 0, failure: why(reason) }),
    );
    set({ routines: next });
  }

  async function readThreads(topicId: string) {
    if (!bridge) return;
    set({ threads: { ...s.threads, [topicId]: reading() } });
    const next: List<StudioConversation> = await bridge.threads(agentId, topicId).then(
      (items) => ({ state: "read", items, total: items.length, failure: "" }),
      (reason) => ({ state: "failed", items: [], total: 0, failure: why(reason) }),
    );
    set({ threads: { ...s.threads, [topicId]: next } });
  }

  async function readSection(section: StudioSideSection) {
    if (!bridge?.section) return;
    const before = s.sections[section]?.items ?? [];
    set({ sections: { ...s.sections, [section]: { ...reading(), items: before } } });
    const next: List<StudioConversation> = await bridge.section(agentId, section).then(
      (page) => ({ state: "read", items: page.conversations, total: page.total, failure: "" }),
      (reason) => ({ state: "failed", items: [], total: 0, failure: why(reason) }),
    );
    set({ sections: { ...s.sections, [section]: next } });
  }

  /** The sections on show or read before: the Chat tab's, the archive when open, the outside ones. */
  const readSections = () => {
    for (const section of CHAT) void readSection(section);
    if (s.archiveOpen || s.sections.archived) void readSection("archived");
    if (s.tab === "channels" || s.sections.channel) for (const o of OUTSIDE) void readSection(o);
  };

  const readAll = () => {
    readAt = now();
    void readTopics();
    void readRoutines();
    for (const topicId of s.unfolded) void readThreads(topicId);
    readSections();
  };
  readAll();
  started = true;

  return {
    state: () => s,
    sections: sectioned,
    edits: !!bridge?.createTopic && !!bridge.update,
    tab(tab) {
      set({ tab, menu: undefined });
      if (tab === "channels" && !s.sections.channel) for (const o of OUTSIDE) void readSection(o);
    },
    unfold(topicId) {
      if (s.unfolded.includes(topicId)) {
        set({ unfolded: s.unfolded.filter((t) => t !== topicId) });
        return;
      }
      set({ unfolded: [...s.unfolded, topicId] });
      if (!s.threads[topicId] || s.threads[topicId].state === "failed") void readThreads(topicId);
    },
    show: (panel) => set(panel ? { panel } : { panel: undefined }),
    foldArchive() {
      set({ archiveOpen: !s.archiveOpen });
      if (s.archiveOpen && s.sections.archived?.state !== "read") void readSection("archived");
    },
    naming: (on) =>
      set(
        on
          ? { naming: { name: "", busy: false, failure: "", focus: true } }
          : { naming: undefined },
      ),
    typeName(name) {
      if (s.naming) s = { ...s, naming: { ...s.naming, name, focus: false } };
    },
    async createTopic() {
      const name = s.naming?.name.trim() ?? "";
      if (!bridge?.createTopic || !name || s.naming?.busy) return;
      set({ naming: { name, busy: true, failure: "", focus: false } });
      try {
        const topic = await bridge.createTopic(agentId, name);
        set({ naming: undefined, unfolded: [...s.unfolded, topic.id] });
        void readTopics();
        void readThreads(topic.id);
      } catch (reason) {
        set({ naming: { name, busy: false, failure: why(reason), focus: true } });
      }
    },
    menu: (row) => set({ menu: row }),
    async change(conversationId, change) {
      if (!bridge?.update) return;
      set({ menu: undefined, rowFailure: "" });
      try {
        await bridge.update(conversationId, change);
      } catch (reason) {
        set({ rowFailure: why(reason) });
        return;
      }
      readSections();
      for (const topicId of s.unfolded) void readThreads(topicId);
    },
    again: readAll,
    focused() {
      if (now() - readAt >= STALE) readAll();
    },
    made(topicId) {
      if (topicId) {
        void readTopics();
        void readThreads(topicId);
      } else {
        void readSection("running");
        void readSection("recent");
      }
    },
    noticed(seen) {
      const first = seenBefore === undefined;
      if (seen === seenBefore) return;
      seenBefore = seen;
      if (!first && sectioned) for (const section of CHAT) void readSection(section);
    },
    dispose() {
      disposed = true;
    },
  };
}

/** What starts a routine, in a sentence: the schedule as endue AI words it, a webhook, an event. */
export function routineStarts(lang: Lang, r: StudioRoutine): string {
  switch (r.trigger.kind) {
    case "webhook":
      return endueText(lang, "sideRoutineWebhook");
    case "event":
      return endueText(lang, "sideRoutineEvent");
    default:
      return r.trigger.text || endueText(lang, "sideRoutineSchedule");
  }
}

/** When a routine last ran and how that ended, or that it has not run yet. */
export function routineRan(lang: Lang, r: StudioRoutine, at: number): string {
  if (!r.lastRunAt) return endueText(lang, "sideRoutineNever");
  const status = r.lastRunStatus ?? "";
  const how =
    status === "completed"
      ? endueText(lang, "sideRunCompleted")
      : status === "failed"
        ? endueText(lang, "sideRunFailed")
        : status === "running"
          ? endueText(lang, "sideRunRunning")
          : endueText(lang, "sideRunOther", { status });
  return endueText(lang, "sideRoutineRan", { when: when(lang, r.lastRunAt, at), how });
}

/** The outputs line: how many the agent made and when the newest changed. */
export function outputsLine(lang: Lang, outputs: StudioOutputs, at: number): string {
  return outputs.latestAt
    ? endueText(lang, "sideOutputsLine", {
        n: outputs.count,
        when: when(lang, outputs.latestAt, at),
      })
    : endueText(lang, "sideOutputsLineNone", { n: outputs.count });
}

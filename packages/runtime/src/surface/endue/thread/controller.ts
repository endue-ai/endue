/**
 * One agent window's conversation as it goes (ADR 0411): which conversation it shows, its messages
 * read a page at a time, the person's line sent into it, the run followed through
 * `studio.chat.event`, a stop, Try again, the read marked on the way in, and the answer to a question
 * the run stopped on (ADR 0729), followed as a send is. A window opened on a conversation whose run
 * is in flight attaches to it.
 */
import type { StudioApprovalLevel, StudioChatEventData } from "@endue-ai/bridge";
import type { StudioThreadBridge } from "../../../bridge/types";
import { type Attachment, wire } from "../../../shell/attachments";
import type { ShellCtx } from "../../../shell/context";
import { loadEndue } from "../../../system/endue";
import { afterAnswer, answeredBy, freshPicks, type Picks } from "./ask";
import type { AskAnswer, AskOptions } from "./ask-view";
import { type Conditions, forNewChat, lineConditions, plainConditions } from "./conditions";
import { applyEvent, emptyThread, sent, type Thread, tryAgain, withPage } from "./model";

/** What did not go through last: a read of the conversation, the person's line, or a stop. */
export interface ThreadFailure {
  of: "read" | "send" | "stop";
  error: unknown;
}

export interface ThreadControl {
  thread(): Thread;
  /** The conversation shown; `undefined` is a new chat, in `topicId` when given (a new thread). */
  select(conversationId: string | undefined, topicId?: string): void;
  /** Send the person's line, with the files they attached (ADR 0740) and the skill command it
   * names with the / palette (ADR 0752). */
  send(text: string, files?: readonly Attachment[], invokedTool?: string): Promise<void>;
  stop(): Promise<void>;
  retry(): Promise<void>;
  /** Read the page before the oldest message held. */
  older(): Promise<void>;
  /** Read older pages until `messageId` is held (ADR 0750); whether it is. */
  reveal(messageId: string): Promise<boolean>;
  /** A message pinned at `pinnedAt`, or unpinned (ADR 0750). */
  pinned(messageId: string, pinnedAt: string | undefined): void;
  /** Rewind the conversation from a message (ADR 0751), then read it again; how many went. */
  rewind(messageId: string): Promise<number>;
  /** What did not go through last, until it does or another thing is asked. */
  failure(): ThreadFailure | undefined;
  /** The question cards' picks and answers (ADR 0729). */
  ask: AskOptions;
  /** The request's conditions the composer sets (ADR 0730). */
  conditions: ConditionsControl;
  dispose(): void;
}

export interface ConditionsControl {
  get(): Conditions;
  set(next: Conditions): void;
  level(level: StudioApprovalLevel): Promise<void>;
  models(): { models: string[]; default?: string };
  failure(): string;
}

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
/** The older pages read at most to reach a match (30 messages each). */
const REVEAL_PAGES = 10;

/** A message id the platform keeps one send of: letters and digits, 8 to 64. */
function messageId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `desk_${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export function threadControl(
  ctx: ShellCtx,
  agentId: string,
  bridge: StudioThreadBridge,
  changed: (what: "messages" | "run") => void,
  spaceId?: string,
): ThreadControl {
  let t = emptyThread();
  let failure: ThreadFailure | undefined;
  let disposed = false;
  let unconfirmed: { line: string; id: string; generation: number } | undefined;
  /** Which selection a read answers; a later select makes an earlier read stale. */
  let generation = 0;

  const set = (next: Thread, what: "messages" | "run") => {
    t = next;
    if (!disposed) changed(what);
  };

  /** Steps that came before a new chat's send answered with its conversation. */
  let early: StudioChatEventData[] | undefined;

  const take = (e: StudioChatEventData) => {
    const before = t.messages.length;
    const next = applyEvent(t, e, iso(ctx.wall()));
    // The run ended, whatever its stop came to.
    if (!next.run && failure?.of === "stop") failure = undefined;
    set(next, next.messages.length !== before ? "messages" : "run");
    if (e.kind === "completed" || e.kind === "cancelled") void loadEndue(ctx);
  };

  const off = bridge.onEvent((e: StudioChatEventData) => {
    if (e.conversationId === t.conversationId) take(e);
    else early?.push(e);
  });

  async function open(conversationId: string) {
    const mine = ++generation;
    failure = undefined;
    set(emptyThread(conversationId), "messages");
    const running = ctx.store
      .get()
      .endue.conversations.find((c) => c.id === conversationId)?.lastRunStatus;
    try {
      const [page, read] = await Promise.all([
        bridge.messages(conversationId),
        bridge.read(conversationId).catch(() => undefined),
      ]);
      if (mine !== generation) return;
      const previousReadAt = read?.previousReadAt;
      conditions = { ...conditions, approval: read?.approvalLevel ?? "auto" };
      set(
        { ...withPage(t, page, false), ...(previousReadAt ? { previousReadAt } : {}) },
        "messages",
      );
      if (running === "running")
        await bridge.attach(conversationId, agentId).catch(() => undefined);
    } catch (reason) {
      if (mine !== generation) return;
      failure = { of: "read", error: reason };
      set({ ...t, reading: false }, "messages");
    }
  }

  async function older() {
    const first = t.messages[0];
    if (!t.conversationId || !t.hasMore || t.reading || !first) return;
    const mine = generation;
    set({ ...t, reading: true }, "messages");
    const page = await bridge.messages(t.conversationId, first.id).catch(() => undefined);
    if (mine !== generation) return;
    set(page ? withPage(t, page, true) : { ...t, reading: false }, "messages");
  }

  async function send(text: string, files: readonly Attachment[] = [], invokedTool?: string) {
    const mine = generation;
    const line = text.trim();
    if (disposed || !line || (t.run && t.run.state !== "failed")) return;
    failure = undefined;
    const id =
      unconfirmed?.line === line && unconfirmed.generation === mine ? unconfirmed.id : messageId();
    unconfirmed = { line, id, generation: mine };
    const fresh = t.conversationId === undefined;
    if (fresh) early = [];
    set(sent(t, line, `local_${id}`, iso(ctx.wall()), files.length), "messages");
    try {
      const result = await bridge.send({
        agentId,
        ...(spaceId ? { spaceId } : {}),
        ...(t.conversationId ? { conversationId: t.conversationId } : {}),
        ...(fresh && t.topicId ? { topicId: t.topicId } : {}),
        ...(spaceId ? {} : lineConditions(conditions, models.models, fresh)),
        ...(files.length && !spaceId ? { attachments: files.map(wire) } : {}),
        ...(invokedTool && !spaceId ? { invokedTool } : {}),
        text: line,
        messageId: id,
      });
      if (disposed || mine !== generation) return;
      unconfirmed = undefined;
      if (fresh) {
        generation++;
        set({ ...t, conversationId: result.conversationId }, "messages");
        for (const e of early ?? []) if (e.conversationId === result.conversationId) take(e);
        void loadEndue(ctx);
      }
    } catch (reason) {
      if (disposed || mine !== generation) return;
      failure = { of: "send", error: reason };
      const { run: _, ...rest } = t;
      set({ ...rest, messages: rest.messages.filter((m) => m.id !== `local_${id}`) }, "messages");
    } finally {
      if (fresh) early = undefined;
    }
  }

  let conditions: Conditions = plainConditions();
  let models: { models: string[]; default?: string } = { models: [] };
  let levelFailure = "";
  if (bridge.models && !spaceId)
    void bridge
      .models(agentId)
      .then((m) => {
        models = m;
        if (!disposed) changed("run");
      })
      .catch(() => undefined);

  const conditionsControl: ConditionsControl = {
    get: () => conditions,
    set(next) {
      conditions = next;
    },
    async level(level) {
      levelFailure = "";
      const before = conditions;
      conditions = { ...conditions, approval: level };
      const id = t.conversationId;
      if (!id || !bridge.approval) return;
      try {
        conditions = { ...conditions, approval: await bridge.approval(id, level) };
      } catch (reason) {
        levelFailure = reason instanceof Error ? reason.message : String(reason);
        conditions = before;
      }
    },
    models: () => models,
    failure: () => levelFailure,
  };

  const picks = new Map<string, Picks>();
  let askFailure = "";

  async function answer(a: AskAnswer, asked?: string) {
    const conversationId = t.conversationId;
    if (disposed || !conversationId) return;
    const mine = generation;
    const before = t;
    askFailure = "";
    // The card folds and the new run shows at once, as a sent line does: the run's first steps
    // may arrive before the answer is acknowledged.
    set(afterAnswer(t, answeredBy(a, iso(ctx.wall())), asked, iso(ctx.wall())), "messages");
    try {
      await bridge.answer({ agentId, conversationId, messageId: messageId(), ...a });
      if (disposed || mine !== generation) return;
      picks.delete(a.correlationId);
    } catch (reason) {
      if (disposed || mine !== generation) return;
      askFailure = reason instanceof Error ? reason.message : String(reason);
      picks.set(a.correlationId, {
        ...(picks.get(a.correlationId) ?? freshPicks()),
        sending: false,
      });
      set(before, "messages");
    }
  }

  const ask: AskOptions = {
    picks: (id) => picks.get(id) ?? freshPicks(),
    set(id, next) {
      picks.set(id, next);
      if (!disposed) changed("messages");
    },
    keep(id, next) {
      picks.set(id, next);
    },
    answer: (a, asked) => void answer(a, asked),
    failure: () => askFailure,
  };

  return {
    thread: () => t,
    ask,
    conditions: conditionsControl,
    select(conversationId, topicId) {
      failure = undefined;
      if (conversationId === undefined) {
        generation++;
        conditions = forNewChat(conditions);
        set(emptyThread(undefined, topicId), "messages");
      } else if (conversationId !== t.conversationId || t.messages.length === 0)
        void open(conversationId);
    },
    send,
    async stop() {
      const runId = t.run?.runId;
      if (!t.conversationId || !runId) return;
      await bridge.stop(t.conversationId, runId).catch((reason) => {
        failure = { of: "stop", error: reason };
        changed("run");
      });
    },
    async retry() {
      const line = tryAgain(t);
      if (line === undefined) return;
      const { run: _, ...rest } = t;
      t = rest;
      await send(line);
    },
    older,
    async reveal(messageId) {
      for (let page = 0; page <= REVEAL_PAGES; page++) {
        if (t.messages.some((m) => m.id === messageId)) return true;
        const held = t.messages.length;
        await older();
        if (t.messages.length === held) return false;
      }
      return t.messages.some((m) => m.id === messageId);
    },
    async rewind(messageId) {
      const id = t.conversationId;
      if (!id || !bridge.rewind || (t.run && t.run.state !== "failed")) return 0;
      const gone = await bridge.rewind(id, messageId);
      await open(id);
      return gone;
    },
    pinned(messageId, pinnedAt) {
      const messages = t.messages.map((m) => {
        if (m.id !== messageId) return m;
        const { pinnedAt: _, ...rest } = m;
        return pinnedAt ? { ...rest, pinnedAt } : rest;
      });
      set({ ...t, messages }, "messages");
    },
    failure: () => failure,
    dispose() {
      disposed = true;
      generation++;
      off();
    },
  };
}

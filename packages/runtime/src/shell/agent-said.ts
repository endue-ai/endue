/**
 * What an agent answered, beside its face (ADR 0770, ADR 0775, ADR 0796): once it answered, a
 * bubble by its floating profile says so, when, how long it took and the line of its reply that
 * says what it came to; once it asks the person something, what it asks; once it failed, that it
 * failed and why, in its own words. For an agent Eris asked, it stays while her thread to the agent
 * does, until the task ends; for a line the talk line sent it (`talk-send.ts`), until the next line
 * or a press on it. The newer of the two shows. A line the talk line sent shows while the agent
 * works on it, too (ADR 0797): the line, how long it has worked, the tools it used and the line it
 * is writing, with Stop; and what an endue agent asks comes with its card's answers. This file
 * reads which answer that is; the bubble is `agent-said-bubble.ts`, kept on the profiles by
 * `agent-said-mount.ts`.
 */
import type { LocalAgentRun, StudioQuestion } from "@endue-ai/bridge";
import { erisText } from "../eris/copy";
import type { ErisThread } from "../eris/threads";
import type { Row } from "../eris/turn-model";
import { writingLine } from "../system/answer-gist";
import { replyGist } from "../system/local-agent-answers";
import type { DeskState } from "./state";
import { type AgentSend, saidIdOf } from "./talk-sends";

/** An agent's answer as its bubble shows it. */
export interface AgentSaid {
  /** Which answer it is, so seeing or putting it away holds for it alone (`agent-said-marks.ts`). */
  id: string;
  state: "working" | "done" | "asks" | "failed";
  /** The line of its reply that says what it came to, why it failed, or that it is writing. */
  line: string;
  /** The whole reply, what it asks or why it failed, or what it has written, when the desk has it. */
  text?: string;
  /** Milliseconds it took, when known. */
  took?: number;
  /** Where the answer is, for an endue agent: its conversation. */
  url?: string;
  /** Where a reply to it goes: the local agent's session, the endue agent's conversation. */
  sessionId?: string;
  conversationId?: string;
  /** While it works (ADR 0797): the line the person sent it, or their answer to what it asked. */
  sent?: string;
  /** When it began working, on the desk's ticker. */
  since?: number;
  /** The tools it used so far: each group's label and calls, or a local agent's count alone. */
  tools?: { label?: string; calls: number }[];
  /** Whether Stop can end it now: its run is known. */
  stoppable?: boolean;
  /** What it asks, as the card its bubble answers (ADR 0797). */
  question?: StudioQuestion;
  /** Why the person's answer could not leave. */
  answerFailed?: string;
}

const ASKED = new Set<ErisThread["kind"]>(["agent", "endue"]);
const gone = (t: ErisThread) => t.phase === "back" || t.phase === "pulled";

type Seen = Pick<DeskState, "erisThreads" | "erisTasks"> &
  Partial<Pick<DeskState, "agentSends" | "localRuns">>;

/**
 * What agent `view` answered last: to the line the talk line sent it, or to her while her thread to
 * it stays, whichever was asked later; none while it works.
 */
export function agentSaid(s: Seen, view: string): AgentSaid | undefined {
  const threads = s.erisThreads.filter((t) => t.view === view && ASKED.has(t.kind) && !gone(t));
  const newest = threads.sort((a, b) => b.task - a.task)[0];
  const task = newest && s.erisTasks.find((t) => t.key === newest.task);
  const sent = s.agentSends?.find((x) => x.view === view);
  if (sent && (!task || sent.at >= task.startedAt)) return sentSaid(s, sent);
  if (!newest) return undefined;
  const row: Row | undefined = task?.steps?.find((r) => r.key === newest.place);
  if (!row || (row.state !== "done" && row.state !== "failed")) return undefined;
  const url = task?.urls?.[row.key];
  const line = (row.state === "failed" ? row.message : row.gist)?.trim() ?? "";
  return {
    id: `task:${newest.task}:${newest.place}`,
    state: row.state,
    line,
    ...(row.took !== undefined ? { took: row.took } : {}),
    ...(url ? { url } : {}),
  };
}

/** A line sent straight to an agent while it works on it (ADR 0797). */
function working(sent: AgentSend, run?: LocalAgentRun): AgentSaid {
  const written = (run ? run.text : sent.live) ?? "";
  const tools = run
    ? (run.tools ?? 0) > 0
      ? [{ calls: run.tools }]
      : []
    : (sent.work?.groups ?? []).map((g) => ({ label: g.label, calls: g.calls }));
  const sessionId = run?.sessionId ?? sent.sessionId;
  return {
    id: saidIdOf(sent, "working"),
    state: "working",
    line: writingLine(written) ?? "",
    ...(written.trim() ? { text: written } : {}),
    sent: sent.line,
    since: sent.since ?? sent.at,
    ...(tools.length ? { tools } : {}),
    stoppable: run ? run.state === "running" : !!(sent.chatRun && sent.conversationId),
    ...(sessionId ? { sessionId } : {}),
    ...(sent.conversationId ? { conversationId: sent.conversationId } : {}),
  };
}

/** What a line sent straight to an agent came to, or how it works on it now. */
function sentSaid(s: Seen, sent: AgentSend): AgentSaid | undefined {
  const id = saidIdOf(sent, sent.state);
  const run = sent.runId ? s.localRuns?.find((r) => r.runId === sent.runId) : undefined;
  if (run) {
    if (run.state === "running") return working(sent, run);
    if (run.state !== "done" && run.state !== "failed" && run.state !== "stopped") return undefined;
    const took = run.endedAt ? Date.parse(run.endedAt) - Date.parse(run.startedAt) : undefined;
    const done = run.state === "done";
    const line = done ? (replyGist({ state: "done", text: run.text }) ?? "") : (run.error ?? "");
    const text = done ? run.text : run.error;
    const sessionId = run.sessionId ?? sent.sessionId;
    return {
      id: saidIdOf(sent, "done"),
      state: done ? "done" : "failed",
      line,
      ...(text?.trim() ? { text } : {}),
      ...(took !== undefined && Number.isFinite(took) ? { took } : {}),
      ...(sessionId ? { sessionId } : {}),
    };
  }
  if (sent.state === "working") return working(sent);
  return {
    id,
    state: sent.state,
    line: sent.said ?? "",
    ...(sent.text ? { text: sent.text } : {}),
    ...(sent.took !== undefined ? { took: sent.took } : {}),
    ...(sent.sessionId ? { sessionId: sent.sessionId } : {}),
    ...(sent.conversationId ? { conversationId: sent.conversationId } : {}),
    ...(sent.state === "asks" && sent.question ? { question: sent.question } : {}),
    ...(sent.answerFailed ? { answerFailed: sent.answerFailed } : {}),
  };
}

const CHIPS = {
  working: "agentSaid.working",
  done: "agentSaid.answered",
  asks: "agentSaid.asks",
  failed: "agentSaid.failed",
} as const;

/** The bubble's chip: working, answered, asks or failed. */
export function saidChip(lang: DeskState["lang"], said: Pick<AgentSaid, "state">): string {
  return erisText(lang, CHIPS[said.state]);
}

/** How long it has worked, in whole seconds, then minutes and seconds (ADR 0797). */
export function workedFor(lang: DeskState["lang"], ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return erisText(lang, "agentSaid.seconds", { n: seconds });
  return erisText(lang, "agentSaid.minutesSeconds", {
    m: Math.floor(seconds / 60),
    s: seconds % 60,
  });
}

/** The tools it used so far, as the bubble's small chips: at most `most`, then how many more. */
export function toolChips(lang: DeskState["lang"], tools: AgentSaid["tools"], most = 3): string[] {
  const all = (tools ?? []).filter((t) => t.calls > 0);
  const chips = all
    .slice(0, most)
    .map((t) =>
      t.label ? `${t.label} ${t.calls}` : erisText(lang, "agentSaid.toolCalls", { n: t.calls }),
    );
  if (all.length > most) chips.push(`+${all.length - most}`);
  return chips;
}

/** How long ago, in the bubble's words: just now under a minute, then minutes, then hours. */
export function agoOf(lang: DeskState["lang"], ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return erisText(lang, "agentSaid.justNow");
  if (minutes < 60) return erisText(lang, "agentSaid.minutesAgo", { n: minutes });
  return erisText(lang, "agentSaid.hoursAgo", { n: Math.floor(minutes / 60) });
}

/**
 * The words beside the chip: how long ago it came, when known, and how long it took; while it
 * works, how long it has worked so far (`now` on the desk's ticker).
 */
export function saidMeta(
  lang: DeskState["lang"],
  said: AgentSaid,
  ago?: number,
  now?: number,
): string {
  if (said.state === "working")
    return now !== undefined && said.since !== undefined ? workedFor(lang, now - said.since) : "";
  const parts: string[] = [];
  if (ago !== undefined) parts.push(agoOf(lang, ago));
  if (said.took !== undefined && said.took >= 100)
    parts.push(erisText(lang, "turn.took", { s: (said.took / 1000).toFixed(1) }));
  return parts.join(" · ");
}

/**
 * The bubble's line: the reply's gist, what the agent asks, or why it failed; a failure that came
 * back without a reason says so, so the bubble never reads as a bare "failed" (ADR 0793).
 */
export function saidLine(lang: DeskState["lang"], said: AgentSaid): string {
  const line = said.line.trim();
  if (line || said.state !== "failed") return line;
  return erisText(lang, "agentSaid.noReason");
}

/** How far a bubble keeps from the desk's edge, and its near side from its face's middle. */
const EDGE = 8;
const BESIDE = 50;

/**
 * Which side of its face a bubble stands: the right, unless it would run past the desk's right
 * edge there and the left has the room.
 */
export function sideOf(
  layer: HTMLElement,
  float: HTMLElement,
  bubble: HTMLElement,
): "left" | "right" {
  const room = layer.getBoundingClientRect();
  const face = float.getBoundingClientRect();
  const centre = face.left + face.width / 2;
  const width = bubble.offsetWidth;
  const right = centre + BESIDE + width <= room.right - EDGE;
  return right || centre - BESIDE - width < room.left + EDGE ? "right" : "left";
}

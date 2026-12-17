/**
 * What an agent answered, beside its face (ADR 0770, ADR 0775, ADR 0796): once it answered, a
 * bubble by its floating profile says so, when, how long it took and the line of its reply that
 * says what it came to; once it asks the person something, what it asks; once it failed, that it
 * failed and why, in its own words. For an agent Eris asked, it stays while her thread to the agent
 * does, until the task ends; for a line the talk line sent it (`talk-send.ts`), until the next line
 * or a press on it. The newer of the two shows. This file reads which answer that is; the bubble
 * is `agent-said-bubble.ts`, kept on the profiles by `agent-said-mount.ts`.
 */
import { erisText } from "../eris/copy";
import type { ErisThread } from "../eris/threads";
import type { Row } from "../eris/turn-model";
import { replyGist } from "../system/local-agent-answers";
import type { DeskState } from "./state";
import type { AgentSend } from "./talk-send";

/** An agent's answer as its bubble shows it. */
export interface AgentSaid {
  /** Which answer it is, so seeing or putting it away holds for it alone (`agent-said-marks.ts`). */
  id: string;
  state: "done" | "asks" | "failed";
  /** The line of its reply that says what it came to, or why it failed. */
  line: string;
  /** The whole reply, or what it asks or why it failed, when the desk has it. */
  text?: string;
  /** Milliseconds it took, when known. */
  took?: number;
  /** Where the answer is, for an endue agent: its conversation. */
  url?: string;
  /** Where a reply to it goes: the local agent's session, the endue agent's conversation. */
  sessionId?: string;
  conversationId?: string;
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

/** What a line sent straight to an agent came to; none while it works. */
function sentSaid(s: Seen, sent: AgentSend): AgentSaid | undefined {
  const id = `send:${sent.at}`;
  const run = sent.runId ? s.localRuns?.find((r) => r.runId === sent.runId) : undefined;
  if (run) {
    if (run.state !== "done" && run.state !== "failed" && run.state !== "stopped") return undefined;
    const took = run.endedAt ? Date.parse(run.endedAt) - Date.parse(run.startedAt) : undefined;
    const done = run.state === "done";
    const line = done ? (replyGist({ state: "done", text: run.text }) ?? "") : (run.error ?? "");
    const text = done ? run.text : run.error;
    const sessionId = run.sessionId ?? sent.sessionId;
    return {
      id,
      state: done ? "done" : "failed",
      line,
      ...(text?.trim() ? { text } : {}),
      ...(took !== undefined && Number.isFinite(took) ? { took } : {}),
      ...(sessionId ? { sessionId } : {}),
    };
  }
  if (sent.state === "working") return undefined;
  return {
    id,
    state: sent.state,
    line: sent.said ?? "",
    ...(sent.text ? { text: sent.text } : {}),
    ...(sent.took !== undefined ? { took: sent.took } : {}),
    ...(sent.sessionId ? { sessionId: sent.sessionId } : {}),
    ...(sent.conversationId ? { conversationId: sent.conversationId } : {}),
  };
}

/** The bubble's chip: answered, asks or failed. */
export function saidChip(lang: DeskState["lang"], said: Pick<AgentSaid, "state">): string {
  const key =
    said.state === "done"
      ? "agentSaid.answered"
      : said.state === "asks"
        ? "agentSaid.asks"
        : "agentSaid.failed";
  return erisText(lang, key);
}

/** How long ago, in the bubble's words: just now under a minute, then minutes, then hours. */
export function agoOf(lang: DeskState["lang"], ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return erisText(lang, "agentSaid.justNow");
  if (minutes < 60) return erisText(lang, "agentSaid.minutesAgo", { n: minutes });
  return erisText(lang, "agentSaid.hoursAgo", { n: Math.floor(minutes / 60) });
}

/** The words beside the chip: how long ago it came, when known, and how long it took. */
export function saidMeta(lang: DeskState["lang"], said: AgentSaid, ago?: number): string {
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

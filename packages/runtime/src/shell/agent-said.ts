/**
 * What an agent answered, beside its face (ADR 0770, ADR 0775): once it answered, a bubble by its
 * floating profile says so, how long it took and the first line of its reply; once it asks the
 * person something, what it asks; once it failed, that it failed and why, in its own words. For an
 * agent Eris asked, it stays while her thread to the agent does, until the task ends; for a line the
 * talk line sent it (`talk-send.ts`), until the next line or a press on it. The newer of the two
 * shows. It is hidden while the screen is shared. A press on it opens where the answer is: the
 * agent's session on its screen, or the endue agent's conversation. Her thread carries the same
 * line back to her (`eris/thread-chips.ts`). Its words are the row of her task (`eris/turn-model.ts`).
 */
import { showsOverApps } from "../attention/state";
import { erisText } from "../eris/copy";
import type { ErisThread } from "../eris/threads";
import type { Row } from "../eris/turn-model";
import { agentConversationPage, ENDUE_AGENT_VIEW } from "../system/endue-ids";
import { openTalk } from "../system/endue-open";
import { replyGist } from "../system/local-agent-answers";
import { selectLocalAgent } from "../system/local-agents";
import { isLocalAgent, LOCAL_VIEW } from "../system/local-ids";
import { agentOfView, openAgent } from "./agent-ref";
import type { ShellCtx } from "./context";
import { h, listen } from "./dom";
import type { DeskState } from "./state";
import type { AgentSend } from "./talk-send";

/** An agent's answer as its bubble shows it. */
export interface AgentSaid {
  state: "done" | "asks" | "failed";
  /** The first line of its reply, or why it failed. */
  line: string;
  /** Milliseconds it took, when known. */
  took?: number;
  /** Where the answer is, for an endue agent: its conversation. */
  url?: string;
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
    state: row.state,
    line,
    ...(row.took !== undefined ? { took: row.took } : {}),
    ...(url ? { url } : {}),
  };
}

/** What a line sent straight to an agent came to; none while it works. */
function sentSaid(s: Seen, sent: AgentSend): AgentSaid | undefined {
  const run = sent.runId ? s.localRuns?.find((r) => r.runId === sent.runId) : undefined;
  if (run) {
    if (run.state !== "done" && run.state !== "failed" && run.state !== "stopped") return undefined;
    const took = run.endedAt ? Date.parse(run.endedAt) - Date.parse(run.startedAt) : undefined;
    const done = run.state === "done";
    const line = done ? (replyGist({ state: "done", text: run.text }) ?? "") : (run.error ?? "");
    return {
      state: done ? "done" : "failed",
      line,
      ...(took !== undefined && Number.isFinite(took) ? { took } : {}),
    };
  }
  if (sent.state === "working") return undefined;
  return {
    state: sent.state,
    line: sent.said ?? "",
    ...(sent.took !== undefined ? { took: sent.took } : {}),
  };
}

/** The bubble's head: answered or failed, and how long it took. */
export function saidHead(lang: DeskState["lang"], said: AgentSaid): string {
  const key =
    said.state === "done"
      ? "agentSaid.answered"
      : said.state === "asks"
        ? "agentSaid.asks"
        : "agentSaid.failed";
  const word = erisText(lang, key);
  if (said.took === undefined || said.took < 100) return word;
  return `${word} · ${erisText(lang, "turn.took", { s: (said.took / 1000).toFixed(1) })}`;
}

/**
 * The bubble's line: the reply's first line, what the agent asks, or why it failed; a failure that
 * came back without a reason says so, so the bubble never reads as a bare "failed" (ADR 0793).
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

/** The session of agent `id` her latest run of it worked in. */
function sessionOf(s: DeskState, id: string): string | undefined {
  const mine = s.localRuns.filter((r) => r.agent === id && s.erisRuns.includes(r.runId));
  return mine.at(-1)?.sessionId;
}

/** Keep each floating profile's bubble in `layer` (the profiles' own); returns its end. */
export function mountAgentSaid(layer: HTMLElement, ctx: ShellCtx): () => void {
  const bubbles = new Map<HTMLElement, HTMLElement>();
  const press = (view: string, e: MouseEvent) => {
    const s = ctx.store.get();
    const sent = s.agentSends?.find((x) => x.view === view);
    if (sent && agentSaid(s, view) === undefined) return;
    if (sent) {
      // Opened, the line's answer is seen: its bubble goes.
      ctx.store.set((now) => ({ agentSends: now.agentSends.filter((x) => x !== sent) }));
      const ref = agentOfView(view);
      if (ref?.kind === "local" && isLocalAgent(ref.id))
        return selectLocalAgent(ctx, ref.id, sent.sessionId);
      // An endue agent's window on the conversation the line went into; ⌘ opens endue.ai.
      if (ref?.kind === "endue" && sent.conversationId)
        return openTalk(ctx, { url: agentConversationPage(ref.id, sent.conversationId) }, e);
      if (ref) return openAgent(ctx, ref);
    }
    const said = agentSaid(s, view);
    if (said?.url) {
      // Its conversation in its window on the desk; ⌘ opens endue.ai (ADR 0774).
      openTalk(ctx, { url: said.url }, e);
      return;
    }
    const local = view.startsWith(LOCAL_VIEW) ? view.slice(LOCAL_VIEW.length) : "";
    if (isLocalAgent(local)) {
      selectLocalAgent(ctx, local, sessionOf(s, local));
      return;
    }
    const ref = agentOfView(view);
    if (ref && view.startsWith(ENDUE_AGENT_VIEW)) openAgent(ctx, ref);
  };
  const draw = () => {
    const s = ctx.store.get();
    const sharing = !!ctx.attention && !showsOverApps(ctx.attention.now());
    const floats = [...layer.querySelectorAll<HTMLElement>(".agent-float[data-view]")];
    for (const [float, bubble] of bubbles) {
      if (floats.includes(float)) continue;
      bubble.remove();
      bubbles.delete(float);
    }
    for (const float of floats) {
      const view = float.dataset.view ?? "";
      const said = sharing ? undefined : agentSaid(s, view);
      let bubble = bubbles.get(float);
      if (!said) {
        if (bubble) bubble.hidden = true;
        continue;
      }
      if (!bubble) {
        const made = h(
          "button",
          { class: "btn agent-float-said", type: "button" },
          h("span", { class: "agent-float-said-head" }),
          h("span", { class: "agent-float-said-line" }),
        );
        listen(made, "click", (e) => {
          e.stopPropagation();
          press(float.dataset.view ?? "", e as MouseEvent);
        });
        float.append(made);
        bubbles.set(float, made);
        bubble = made;
      }
      bubble.hidden = false;
      bubble.dataset.state = said.state;
      const [head, line] = [...bubble.children] as HTMLElement[];
      const top = saidHead(s.lang, said);
      const words = saidLine(s.lang, said);
      if (head && head.textContent !== top) head.textContent = top;
      if (line && line.textContent !== words) line.textContent = words;
      line?.toggleAttribute("hidden", !words);
      bubble.title = words;
      bubble.dataset.side = sideOf(layer, float, bubble);
    }
  };
  const later = () => queueMicrotask(draw);
  const offs = [
    // After the profiles draw in the same change.
    ctx.store.watch(
      (s) => [s.erisThreads, s.erisTasks, s.floats, s.lang, s.localRuns, s.agentSends],
      later,
    ),
    ...(ctx.attention ? [ctx.attention.watch(later)] : []),
  ];
  draw();
  return () => {
    for (const off of offs) off();
    for (const bubble of bubbles.values()) bubble.remove();
  };
}

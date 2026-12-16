/**
 * What an agent Eris asked answered, beside its face (ADR 0770): once it answered, a bubble by its
 * floating profile says so, how long it took and the first line of its reply; once it failed, that
 * it failed and why, in its own words. It stays while her thread to the agent does, until the task
 * ends, and is hidden while the screen is shared. A press on it opens where the answer is: the
 * agent's session on its screen, or the endue agent's conversation. Her thread carries the same
 * line back to her (`eris/thread-chips.ts`). Its words are the row of her task (`eris/turn-model.ts`).
 */
import { showsOverApps } from "../attention/state";
import { erisText } from "../eris/copy";
import type { ErisThread } from "../eris/threads";
import type { Row } from "../eris/turn-model";
import { ENDUE_AGENT_VIEW } from "../system/endue-ids";
import { openTalk } from "../system/endue-open";
import { selectLocalAgent } from "../system/local-agents";
import { isLocalAgent, LOCAL_VIEW } from "../system/local-ids";
import { agentOfView, openAgent } from "./agent-ref";
import type { ShellCtx } from "./context";
import { h, listen } from "./dom";
import type { DeskState } from "./state";

/** An agent's answer as its bubble shows it. */
export interface AgentSaid {
  state: "done" | "failed";
  /** The first line of its reply, or why it failed. */
  line: string;
  /** Milliseconds it took, when known. */
  took?: number;
  /** Where the answer is, for an endue agent: its conversation. */
  url?: string;
}

const ASKED = new Set<ErisThread["kind"]>(["agent", "endue"]);
const gone = (t: ErisThread) => t.phase === "back" || t.phase === "pulled";

/** What agent `view` answered her last, while her thread to it stays; none while it works. */
export function agentSaid(
  s: Pick<DeskState, "erisThreads" | "erisTasks">,
  view: string,
): AgentSaid | undefined {
  const threads = s.erisThreads.filter((t) => t.view === view && ASKED.has(t.kind) && !gone(t));
  const newest = threads.sort((a, b) => b.task - a.task)[0];
  if (!newest) return undefined;
  const task = s.erisTasks.find((t) => t.key === newest.task);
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

/** The bubble's head: answered or failed, and how long it took. */
export function saidHead(lang: DeskState["lang"], said: AgentSaid): string {
  const word = erisText(lang, said.state === "done" ? "agentSaid.answered" : "agentSaid.failed");
  if (said.took === undefined || said.took < 100) return word;
  return `${word} · ${erisText(lang, "turn.took", { s: (said.took / 1000).toFixed(1) })}`;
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
      if (head && head.textContent !== top) head.textContent = top;
      if (line && line.textContent !== said.line) line.textContent = said.line;
      line?.toggleAttribute("hidden", !said.line);
      bubble.title = said.line;
    }
  };
  const later = () => queueMicrotask(draw);
  const offs = [
    // After the profiles draw in the same change.
    ctx.store.watch(
      (s) => [s.erisThreads, s.erisTasks, s.floats, s.lang, s.localRuns.length],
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

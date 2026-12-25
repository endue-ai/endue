/**
 * What an endue agent asks about a line the talk line sent it, asked by Eris too (ADR 0797): its
 * question joins her questions (`eris/asks.ts`, ADR 0621), so she says it when her manner lets her,
 * and the person may answer in words. An approval takes a yes or a no; a choice, an option's name
 * or other words; a text question, the words. The bubble answers the same question, and the first
 * answer wins: once the question is answered, on the bubble, in words, or in the agent's window (a
 * run of its conversation starts), or put away, she no longer asks it.
 */
import { type Ask, asksFor } from "../eris/asks";
import { erisText } from "../eris/copy";
import { agentLabel, agentOfView } from "./agent-ref";
import { saidGone } from "./agent-said-marks";
import type { ShellCtx } from "./context";
import { answerChoice, answerTyped, choicesOf, takesWords } from "./talk-act";
import { type AgentSend, drop, type SendCtx, saidIdOf } from "./talk-sends";

/** Her question for the line sent at `send.at`, in its asking round. */
export const voiceAskId = (send: Pick<AgentSend, "view" | "at" | "round">) =>
  `input:${send.view}:${saidIdOf(send, "asks")}`;

/** Letters and digits only, lower case: how a spoken answer is matched to an option. */
const bare = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** The option a spoken line names, if one does: its whole name said, the longest such. */
export function optionSaid(
  options: readonly { value: string; label: string }[],
  line: string,
): string | undefined {
  const said = bare(line);
  const named = options
    .filter((o) => bare(o.label) && said.includes(bare(o.label)))
    .sort((a, b) => bare(b.label).length - bare(a.label).length);
  return named[0]?.value;
}

function askOf(ctx: SendCtx, send: AgentSend, id: string): Ask | undefined {
  const q = send.question;
  const ref = agentOfView(send.view);
  if (!q || !ref) return undefined;
  const s = ctx.store.get();
  const choices = choicesOf(q);
  const names =
    q.kind === "choice" && choices.length ? ` (${choices.map((c) => c.label).join(" / ")})` : "";
  const from = agentLabel(s, ref);
  const line = erisText(s.lang, "ask.input", {
    name: from,
    message: `${q.text || send.said || ""}${names}`.trim(),
  });
  const base = { id, kind: "input" as const, line, from, tier: 2 as const };
  if (q.kind === "approval" && q.approve && q.safe) {
    const { approve, safe } = q;
    return {
      ...base,
      yes: () => answerChoice(ctx, send.view, approve),
      no: () => answerChoice(ctx, send.view, safe),
    };
  }
  if (!takesWords(q)) return undefined;
  return {
    ...base,
    reply: (words: string) => {
      const value = q.kind === "choice" ? optionSaid(choices, words) : undefined;
      return value ? answerChoice(ctx, send.view, value) : answerTyped(ctx, send.view, words);
    },
  };
}

/** Keep her questions in step with what agents ask; returns its end. */
export function watchSendAsks(ctx: SendCtx & Pick<ShellCtx, "store">): () => void {
  const asks = asksFor(ctx.store);
  let mine = new Set<string>();
  const sync = () => {
    const s = ctx.store.get();
    const now = new Set<string>();
    for (const send of s.agentSends ?? []) {
      if (send.state !== "asks" || !send.question) continue;
      if (saidGone(s, send.view, { id: saidIdOf(send, "asks") })) continue;
      const id = voiceAskId(send);
      if (!asks.has(id)) {
        const ask = askOf(ctx, send, id);
        if (!ask) continue;
        asks.add(ask);
      }
      now.add(id);
    }
    for (const id of mine) if (!now.has(id)) asks.drop(id);
    mine = now;
  };
  // Answered in the agent's window: a run of its conversation starts, and the question is over.
  const elsewhere = ctx.bridge.studio?.thread?.onEvent((e) => {
    if (e.kind !== "started") return;
    for (const send of ctx.store.get().agentSends ?? [])
      if (send.state === "asks" && send.conversationId === e.conversationId)
        drop(ctx, send.view, send.at);
  });
  const off = ctx.store.watch((s) => [s.agentSends, s.agentSaidMarks, s.lang], sync);
  sync();
  return () => {
    off();
    elsewhere?.();
    for (const id of mine) asks.drop(id);
  };
}

/**
 * What Eris asks before desk.eris.app.build runs (ADR 0952): which agent builds which app, that it
 * uses the person's own usage of that program, may take a while and may try again up to twice, with
 * the summary in the line and the whole prompt a click away. The agent is the one her tool will
 * pick (`build-agent.ts`); the call's text is its arguments with the prompt last, so a prompt cut
 * short still leaves the rest to read.
 */
import type { Language, LocalAgent, PermApprovalData } from "@endue-ai/bridge";
import { AGENT_NAMES, agentFor } from "../eris-make/build-agent";
import { BUILD } from "../eris-make/specs";
import { field } from "./ask-work";
import { erisText } from "./copy";

/** What she says the call does and on what, and the whole prompt; undefined for any other call. */
export function buildAsked(
  lang: Language,
  data: PermApprovalData,
  agents: readonly LocalAgent[],
): { said: { what: string; target: string }; prompt: string } | undefined {
  if (data.action !== "cmd.invoke" || data.target !== BUILD || data.preview?.kind !== "args")
    return undefined;
  const text = data.preview.text;
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // Cut short: read what it holds.
  }
  const id = agentFor(field(text, parsed, "agent"), agents);
  const agent = id ? AGENT_NAMES[id] : erisText(lang, "ask.codingAgent");
  const name = field(text, parsed, "name") ?? "";
  const what = erisText(lang, "ask.what.build", { name, agent });
  // The line ends in her question, so the summary's own full stop goes.
  const summary = (field(text, parsed, "summary") ?? name).replace(/[.。．]+\s*$/u, "");
  return {
    said: { what, target: summary },
    prompt: field(text, parsed, "prompt") ?? "",
  };
}

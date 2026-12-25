/**
 * What Eris asks before desk.agents.work runs (CX-02, ADR 0099): which program, in which folder,
 * continuing which of its sessions, and what it is told, so a yes knows what changes where. The
 * session's title and folder are read from the program's own files (agents.transcript), never
 * from the call. A call whose args preview was cut before its session gets the plain question.
 */
import type { Language, PermApprovalData } from "@endue-ai/bridge";
import type { LocalAgentsBridge } from "../bridge/types";
import { erisText } from "./copy";

export const WORK = "desk.agents.work";
const NAMES = { claude: "Claude Code", codex: "Codex" } as const;

interface Asked {
  agent: keyof typeof NAMES;
  sessionId: string;
  prompt: string;
}

/** One string field of a JSON object's text, also from text cut short. */
export function field(
  text: string,
  parsed: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = parsed[key];
  if (typeof value === "string") return value;
  const cut = text.match(new RegExp(`"${key}":"((?:[^"\\\\]|\\\\.)*)`))?.[1];
  return cut?.replace(/\\[nrt]/g, " ").replace(/\\(.)/g, "$1");
}

/** desk.agents.work's agent, session and prompt from its held call; undefined for any other. */
export function workAsked(data: PermApprovalData): Asked | undefined {
  if (data.action !== "cmd.invoke" || data.target !== WORK || data.preview?.kind !== "args")
    return undefined;
  const text = data.preview.text;
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // Cut short: read what it holds.
  }
  const agent = field(text, parsed, "agent");
  const sessionId = field(text, parsed, "sessionId");
  if ((agent !== "claude" && agent !== "codex") || !sessionId) return undefined;
  return { agent, sessionId, prompt: field(text, parsed, "prompt") ?? "" };
}

/** What she says the call does and on what; undefined when the session cannot be read. */
export async function workSaid(
  local: LocalAgentsBridge | undefined,
  lang: Language,
  data: PermApprovalData,
): Promise<{ what: string; target: string } | undefined> {
  const asked = workAsked(data);
  if (!asked || !local) return undefined;
  const read = await local.transcript(asked.agent, asked.sessionId, 1).catch(() => undefined);
  if (!read) return undefined;
  const folder =
    (read.session.cwd ?? "")
      .split(/[\\/]+/)
      .filter(Boolean)
      .at(-1) ?? "~";
  const what = erisText(lang, "ask.what.work", {
    agent: NAMES[asked.agent],
    folder,
    title: read.session.title,
  });
  return { what, target: asked.prompt };
}

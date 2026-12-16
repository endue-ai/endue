/**
 * Eris's brains in words (ADR 0712): what a line asks of her brains (the work brain, only
 * this computer, the previous setting back), how a brain is named (endue, codex, claude, local,
 * `connection:<id>`, or a connection's name), and the one thing she never takes in words: a key.
 * A line that holds a key stops here, before any brain hears it, and Settings › Brain opens.
 */
import type { Language } from "@endue-ai/bridge";
import type { BrainName } from "../bridge/types";
import { erisText } from "./copy";

/** The command that opens Settings at a section. */
export const SETTINGS_OPEN = "desk.settings.open";

/** The desk's own brains a role can name, as the settings write them. */
export const OWN_BRAINS: readonly Exclude<BrainName, "custom">[] = [
  "endue",
  "codex",
  "claude",
  "local",
  "echo",
];

/** A connection as Eris's brain commands list it. */
export interface BrainConnectionName {
  id: string;
  name: string;
  onThisComputer: boolean;
}

/** What a line asks of her brains. */
export type BrainAsk =
  | { kind: "role"; role: "talk" | "work"; brain: string }
  | { kind: "local-only"; on: boolean }
  | { kind: "back" }
  | { kind: "key" };

// Keys as services hand them out: OpenAI's and OpenRouter's `sk-…`, Groq's `gsk_…`, Google's
// `AIza…`, Anthropic's `sk-ant-…`, and any long token right after the word key.
const KEY_SHAPES = [
  /\bsk-[A-Za-z0-9_-]{16,}/,
  /\bgsk_[A-Za-z0-9]{20,}/,
  /\bAIza[0-9A-Za-z_-]{30,}/,
  /(?:key|키|キー|密钥|clé|schlüssel)\s*[:=]?\s*[A-Za-z0-9_-]{24,}/i,
];

/** Whether `line` holds something that looks like a key. */
export function keyIn(line: string): boolean {
  return KEY_SHAPES.some((shape) => shape.test(line));
}

const clean = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

const WORK = /\b(work|tool|tools|agentic|loop|errands?)\b|도구|작업|에이전트|루프/;
const LOCAL_ONLY =
  /only on this (computer|machine)|this computer only|local only|이 컴퓨터(에서|안에서)만|로컬만/;
const ANYWHERE = /not only on this computer|anywhere|cloud too|클라우드도|어디서나/;
const BACK =
  /\b(put|go|switch) (it |them )?back\b|previous (brain|model|setting)|undo the (brain|model)|되돌려|이전 (두뇌|모델|설정)/;

/**
 * What `line` asks of her brains, naming a brain from `connections` or her own; undefined when
 * it asks none of these. A line with a key is `key`, whatever else it says.
 */
export function brainAskOf(
  line: string,
  connections: readonly BrainConnectionName[],
): BrainAsk | undefined {
  if (keyIn(line)) return { kind: "key" };
  const said = clean(line);
  if (BACK.test(said)) return { kind: "back" };
  if (ANYWHERE.test(said)) return { kind: "local-only", on: false };
  if (LOCAL_ONLY.test(said)) return { kind: "local-only", on: true };
  const brain = brainNamedIn(said, connections);
  if (!brain) return undefined;
  return { kind: "role", role: WORK.test(said) ? "work" : "talk", brain };
}

/** The brain `said` names: a connection by name or id (the longest name first), else her own. */
export function brainNamedIn(
  said: string,
  connections: readonly BrainConnectionName[],
): string | undefined {
  const text = clean(said);
  const byLength = [...connections].sort((a, b) => b.name.length - a.name.length);
  for (const c of byLength) {
    if (text.includes(clean(c.name)) || text.includes(`connection:${c.id}`) || text === c.id)
      return `connection:${c.id}`;
  }
  if (/\bclaude( code)?\b/.test(text)) return "claude";
  if (/\bcodex\b/.test(text)) return "codex";
  if (/\bendue( ai)?\b/.test(text)) return "endue";
  if (/\b(ollama|local)\b|로컬/.test(text)) return "local";
  return undefined;
}

/**
 * The value a role is set to for `named`: one of her own brains, `connection:<id>`, a connection's
 * id or name; undefined when it names none.
 */
export function brainValueOf(
  named: string,
  connections: readonly BrainConnectionName[],
): string | undefined {
  const text = clean(named);
  if ((OWN_BRAINS as readonly string[]).includes(text)) return text;
  if (text === "claude code") return "claude";
  if (text === "ollama") return "local";
  if (text === "endue ai") return "endue";
  const id = text.startsWith("connection:") ? text.slice("connection:".length) : undefined;
  const found = connections.find((c) => c.id === (id ?? text) || clean(c.name) === text);
  return found ? `connection:${found.id}` : undefined;
}

/**
 * A line that holds a key never reaches a brain: Settings › Brain opens and she says why.
 * `open` runs a desk command; undefined for a line without a key.
 */
export function refuseKey(
  line: string,
  lang: Language,
  open: (command: string, args: unknown) => unknown,
): Promise<string> | undefined {
  if (!keyIn(line)) return undefined;
  void Promise.resolve()
    .then(() => open(SETTINGS_OPEN, { section: "brain" }))
    .catch(() => {});
  return Promise.resolve(erisText(lang, "brain.key"));
}

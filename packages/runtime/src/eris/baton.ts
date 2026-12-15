/**
 * The baton (CX-03, ADR 0762): what an earlier task hands the next one when work moves from one
 * agent to another. A task another one continues from is asked to end its answer with a hand-off
 * (done, decided, left); the baton takes those lines, else the end of the answer, and, for a Claude
 * Code or Codex run, the session it worked in, the files its tools changed and the Claude Code
 * memory notes it read or wrote, from the program's own transcript. The person can add lines to it
 * before it is used, and hold it until they say to pass it (`desk.eris.baton-hold`).
 */
import type { LocalAgentMessage, SettingContribution } from "@endue-ai/bridge";
import type { LocalAgentsBridge } from "../bridge/types";
import type { Helper } from "./delegation-tasks";

export const BATON_HOLD = "desk.eris.baton-hold";
export const BATON_SETTINGS: Record<string, SettingContribution> = {
  [BATON_HOLD]: {
    kind: "boolean",
    default: false,
    description:
      "When work Eris handed out moves from one agent to the next, she first tells you the baton is ready and waits until you say to pass it; you can add a line as you do (ADR 0762). Off, it passes at once.",
  },
};

/** What a task another one continues from is asked, after its own task. */
export const HANDOFF_ASK =
  "\n\nAnother agent continues from your answer. End it with a hand-off of at most three lines:\nDone: what you did\nDecided: what you decided, and why\nLeft: what is left to do";

/** How many lines the person may add, and how long each may be. */
export const ADDED_MAX = 5;
export const LINE_MAX = 300;
const TAIL = 600;
const FILES_MAX = 20;
const NOTES_MAX = 10;
const TURNS = 200;
/** A transcript holds the sessions of these programs. */
const READ = new Set(["claude", "codex"]);
/** Claude Code's tools that write a file; the turn's text is its path. */
const WRITES = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
/** Claude Code's tools that name a file read or written. */
const FILE_TOOLS = new Set([...WRITES, "Read"]);
/** A file a Codex patch adds, changes or deletes. */
const PATCH = /\*\*\* (?:Add|Update|Delete) File: ([^\n"\\]+)/g;
/** A Claude Code memory note: `~/.claude/projects/<project>/memory/<note>.md`. */
const NOTE = /[\\/]\.claude[\\/].*[\\/]memory[\\/][^\\/]+\.md$/;
const LABEL = /^\s*(?:[-*]\s*)?\**\s*(done|decided|left)\s*\**\s*[:：]\s*\**\s*(.+?)\s*$/i;

export interface Baton {
  /** The task it comes from, and its agent's name. */
  from: string;
  name: string;
  session?: { id: string; title?: string; folder?: string; branch?: string };
  handoff: string[];
  changed: string[];
  notes: string[];
}

const clip = (text: string, max = LINE_MAX) =>
  [...text].length > max ? `${[...text].slice(0, max - 1).join("")}…` : text;
const label = (word: string) => `${word[0]?.toUpperCase()}${word.slice(1).toLowerCase()}`;

/** The hand-off lines of an answer (Done, Decided, Left), else its end. */
export function handoffOf(answer: string): string[] {
  const found = answer.split("\n").flatMap((line) => {
    const match = LABEL.exec(line);
    return match?.[1] && match[2] ? [`${label(match[1])}: ${clip(match[2])}`] : [];
  });
  if (found.length) return found.slice(-3);
  const all = answer.trim();
  if (!all) return [];
  if (all.length <= TAIL) return [all];
  const tail = all.slice(-TAIL);
  const line = tail.indexOf("\n");
  return [`…${(line >= 0 ? tail.slice(line + 1) : tail).trim()}`];
}

/** The turns of the session's last run: those after its last prompt. */
export function lastRun(turns: readonly LocalAgentMessage[]): LocalAgentMessage[] {
  const prompt = turns.map((t) => t.role).lastIndexOf("user");
  return turns.slice(prompt + 1);
}

const once = (paths: string[], max: number) =>
  [...new Set(paths.map((p) => p.trim()))].slice(0, max);

/** The files the turns' tools changed: Claude Code's Edit and Write, Codex's apply_patch. */
export function changedFiles(turns: readonly LocalAgentMessage[]): string[] {
  const paths = turns.flatMap((turn) => {
    if (turn.role !== "tool") return [];
    if (turn.name && WRITES.has(turn.name)) return [turn.text];
    return [...turn.text.matchAll(PATCH)].flatMap((m) => (m[1] ? [m[1]] : []));
  });
  return once(paths, FILES_MAX);
}

/** The Claude Code memory notes the turns read or wrote. */
export function memoryNotes(turns: readonly LocalAgentMessage[]): string[] {
  const paths = turns.flatMap((turn) =>
    turn.role === "tool" && turn.name && FILE_TOOLS.has(turn.name) && NOTE.test(turn.text.trim())
      ? [turn.text]
      : [],
  );
  return once(paths, NOTES_MAX);
}

/** `path` inside `folder`, said from it. */
const within = (path: string, folder?: string) =>
  folder && path.startsWith(`${folder.replace(/[\\/]+$/, "")}/`)
    ? path.slice(folder.replace(/[\\/]+$/, "").length + 1)
    : path;

/** What `row`, ended, hands on: its hand-off, and for a program's run, its session and files. */
export async function batonOf(row: Helper, local?: LocalAgentsBridge): Promise<Baton> {
  const baton: Baton = {
    from: row.id,
    name: row.name,
    handoff: handoffOf(row.text),
    changed: [],
    notes: [],
  };
  if (row.source !== "local" || !row.sessionId || !READ.has(row.agent) || !local) return baton;
  const agent = row.agent as "claude" | "codex";
  const read = await local.transcript(agent, row.sessionId, TURNS).catch(() => undefined);
  if (!read) return { ...baton, session: { id: row.sessionId } };
  const { title, cwd, branch } = read.session;
  const turns = lastRun(read.messages);
  return {
    ...baton,
    session: {
      id: row.sessionId,
      ...(title ? { title } : {}),
      ...(cwd ? { folder: cwd } : {}),
      ...(branch ? { branch } : {}),
    },
    changed: changedFiles(turns).map((path) => within(path, cwd)),
    notes: memoryNotes(turns),
  };
}

/** The batons as the next agent reads them, with the lines the person added. */
export function batonText(batons: readonly Baton[], added: readonly string[] = []): string {
  const parts = batons.map((b) => {
    const s = b.session;
    const where = s
      ? ` in session ${s.title ? `"${s.title}" ` : ""}(${s.id})${s.folder ? `, folder ${s.folder}` : ""}${s.branch ? `, branch ${s.branch}` : ""}`
      : "";
    return [
      `From ${b.name} (task ${b.from})${where}:`,
      ...b.handoff.map((line) => `- ${line}`),
      ...(b.changed.length ? [`- Files it changed: ${b.changed.join(", ")}`] : []),
      ...(b.notes.length ? [`- Memory notes it used: ${b.notes.join(", ")}`] : []),
    ].join("\n");
  });
  const person = added.length ? [`The person adds:\n${added.map((l) => `- ${l}`).join("\n")}`] : [];
  return [...parts, ...person].join("\n\n");
}

/** A line the person adds, made safe: one line, cut to length; empty when it says nothing. */
export const addedLine = (line: unknown) =>
  typeof line === "string" ? clip(line.replace(/\s+/g, " ").trim()) : "";

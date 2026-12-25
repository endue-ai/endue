/**
 * What an agent's tool step does (JN-02, ADR 0766): one reader for a run's live steps
 * (`agents.run`, `system/local-agents.ts`) and a session's transcript (the baton, `baton.ts`), so
 * both say the same thing. A step reads, writes or runs, and names its target: Claude Code's Edit,
 * Write, MultiEdit and NotebookEdit and Codex's patches write files; Read, Grep, Glob and searches
 * read; a shell command runs. A thread to an agent says its last step, or once it ended, what it did,
 * in one line of at most 40 characters (`gist`, ADR 0760).
 */
import type { Language } from "@endue-ai/bridge";
import type { DeskState } from "../shell/state";
import { erisText } from "./copy";
import type { Helper } from "./delegation-tasks";

export type StepKind = "read" | "write" | "run";

export interface AgentStep {
  kind: StepKind;
  /** The file it reads or writes, or the command it runs. */
  target?: string;
}

/** A tool step a run told: its tool, and the start of its input. */
export interface RunStep {
  tool: string;
  detail?: string;
}

/** Claude Code's tools that write a file; Codex's file changes come as Edit too. */
export const WRITES = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const READS = new Set(["Read", "Grep", "Glob", "LS", "WebFetch", "WebSearch", "Search"]);
const RUNS = new Set(["Bash", "Run", "shell", "exec_command", "local_shell"]);
/** A file a Codex patch adds, changes or deletes. */
const PATCH = /\*\*\* (?:Add|Update|Delete) File: ([^\n"\\]+)/g;
/** The longest line a thread carries (ADR 0760). */
export const GIST_MAX = 40;

/** The files a tool step or transcript turn writes: a write tool's path, or a patch's files. */
export function writtenFiles(tool: string | undefined, text: string): string[] {
  if (tool && WRITES.has(tool)) return text ? [text] : [];
  return [...text.matchAll(PATCH)].flatMap((m) => (m[1] ? [m[1]] : []));
}

/** What tool step `tool` with input `detail` does. */
export function stepOf(tool: string, detail = ""): AgentStep {
  const first = detail.split("\n")[0]?.trim() ?? "";
  const files = writtenFiles(WRITES.has(tool) ? tool : undefined, detail);
  if (WRITES.has(tool) || files.length) {
    const target = (WRITES.has(tool) ? first.split(", ")[0] : files[0])?.trim();
    return { kind: "write", ...(target ? { target } : {}) };
  }
  if (READS.has(tool)) return { kind: "read", ...(first ? { target: first } : {}) };
  if (RUNS.has(tool)) return { kind: "run", ...(first ? { target: first } : {}) };
  return { kind: "run" };
}

/** `text` cut to `max` characters, with an ellipsis where it was cut. */
export const clipped = (text: string, max = GIST_MAX) =>
  [...text].length > max ? `${[...text].slice(0, max - 1).join("")}…` : text;

/** The short name of a target: a file's name, or a command as it starts. */
const shortOf = (step: AgentStep) =>
  step.target && step.kind !== "run" ? (step.target.split(/[\\/]/).pop() ?? "") : step.target;

/** Step `step` in one line, as a thread says it: "Editing notify-group.ts". */
export function stepGist(lang: Language, step: AgentStep): string {
  const target = shortOf(step);
  if (!target) return clipped(erisText(lang, "step.plain"));
  return clipped(erisText(lang, `step.${step.kind}`, { target }));
}

/** What an ended task did, in one line: its hand-off's Done line, else its answer's first line. */
export function endedGist(answer: string): string | undefined {
  const lines = answer.split("\n").map((l) => l.trim().replace(/^[-*]\s*/, ""));
  const done = lines.find((l) => /^\**\s*done\s*\**\s*[:：]/i.test(l));
  const line = done ? done.replace(/^\**\s*done\s*\**\s*[:：]\s*\**\s*/i, "") : lines.find(Boolean);
  return line ? clipped(line) : undefined;
}

/** What handed task `row` does now, or did: its run's last step while it runs, else its end. */
export function rowGist(
  s: Pick<DeskState, "lang" | "localSteps">,
  row: Helper,
): string | undefined {
  if (row.state === "running") {
    const step = row.runId ? s.localSteps[row.runId] : undefined;
    return step ? stepGist(s.lang, stepOf(step.tool, step.detail)) : undefined;
  }
  return row.state === "done" ? endedGist(row.text) : undefined;
}

/** What the newest of `ids` among `s`'s handed tasks that says anything does or did. */
export function handedGist(
  s: Pick<DeskState, "lang" | "localSteps" | "helpers">,
  ids: readonly string[],
): string | undefined {
  for (const id of [...ids].reverse()) {
    const row = s.helpers.find((h) => h.id === id);
    const said = row && rowGist(s, row);
    if (said) return said;
  }
  return undefined;
}

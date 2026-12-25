/**
 * What one turn of Eris's did in the folder (ADR 0892), as her card shows it: her calls on the
 * folder in their order, the programs she ran with what they print as they print it, and the files
 * her work changed. Fed by the turn's steps and the core's `work.run` and `work.files`; it draws
 * nothing (`log-view.ts` does). A program may outlive the call that started it, and the turn.
 */
import type { WorkFileChange, WorkFilesData, WorkRunData } from "@endue-ai/bridge";
import type { BrainStep } from "../bridge/types";
import { splitTitle } from "../eris/row-words";

/** Who provides the commands on a folder: the core itself. */
export const WORK_PROVIDER = "desk.work";
const FOLDER = `${WORK_PROVIDER}.`;
const RUN = "desk.work.run";
/** Her own changes of files: what they were is kept, so an Undo takes them back. */
const EDITS = new Set(["desk.work.edit", "desk.work.write", "desk.work.patch"]);
/** What a program printed that is kept to read: its last lines, each cut where it runs on. */
const LINES = 200;
const LINE = 400;

/** A program a call of hers started. */
export interface Program {
  runId: string;
  command: string;
  /** What it printed, its last lines; the last one may still be going on. */
  lines: readonly string[];
  running: boolean;
  /** Its exit code; none when it was stopped or a signal ended it. */
  code?: number;
  stopped?: boolean;
  /** The hosts and paths the confinement kept it from. */
  kept: readonly string[];
}

/** One call of hers on the folder. */
export interface Entry {
  callId: string;
  command: string;
  /** What it does, in the desk's language. */
  title: string;
  state: "working" | "done" | "failed";
  /** What it found or did, or why it failed, in one line. */
  said?: string;
  program?: Program;
}

/** What became of a file over the whole turn. */
export interface ChangedFile {
  path: string;
  change: WorkFileChange["change"];
  to?: string;
  added: number;
  removed: number;
}

/** Whether `step` is a call on the folder. */
export const onFolder = (step: Pick<BrainStep, "command">): boolean =>
  step.command.startsWith(FOLDER);

/** `lines` with `text` printed after them: a carriage return starts the line over, as a bar does. */
export function printed(lines: readonly string[], text: string): string[] {
  const parts = text.replaceAll("\r\n", "\n").split("\n");
  const all = lines.length > 0 ? [...lines] : [""];
  parts.forEach((part, at) => {
    const last = at === 0 ? (all.pop() ?? "") : "";
    all.push(
      `${last}${part}`
        .slice(-LINE * 4)
        .split("\r")
        .at(-1)
        ?.slice(0, LINE) ?? "",
    );
  });
  return all.slice(-LINES);
}

/** What `after` did to a file that `before` had already changed. */
function folded(before: ChangedFile, after: WorkFileChange): ChangedFile {
  const lines = {
    added: before.added + (after.added ?? 0),
    removed: before.removed + (after.removed ?? 0),
  };
  const to = after.to ?? before.to;
  // A file she made is new however often it changes; one deleted and written again is changed.
  const change =
    before.change === "added" && after.change === "changed"
      ? "added"
      : before.change === "deleted" && after.change === "added"
        ? "changed"
        : after.change;
  return { path: before.path, change, ...(change === "moved" && to ? { to } : {}), ...lines };
}

export class WorkLog {
  #turn: string | undefined;
  #entries: Entry[] = [];
  #files = new Map<string, ChangedFile>();
  #more = 0;
  #over = false;
  #undone = false;
  /** Programs of this turn whose call has not come: the core may say so first. */
  readonly #early: Program[] = [];

  /** A new turn: nothing of the last one is kept. */
  begin(): void {
    this.#turn = undefined;
    this.#entries = [];
    this.#files.clear();
    this.#more = 0;
    this.#over = false;
    this.#undone = false;
    this.#early.length = 0;
  }

  /** The turn has its id: what the core tells of programs and files names it. */
  named(turn: string): void {
    this.#turn = turn;
  }

  end(): void {
    this.#over = true;
  }

  /** What this turn changed was taken back, or done again. */
  undid(undone: boolean): void {
    this.#undone = undone;
  }

  turn(): string | undefined {
    return this.#turn;
  }

  entries(): readonly Entry[] {
    return this.#entries;
  }

  files(): readonly ChangedFile[] {
    return [...this.#files.values()];
  }

  /** How many files changed, with those the core did not name. */
  changed(): number {
    return this.#files.size + this.#more;
  }

  over(): boolean {
    return this.#over;
  }

  undone(): boolean {
    return this.#undone;
  }

  /** Whether an Undo has something to take back: what a program changed by itself stays. */
  undoable(): boolean {
    return this.#entries.some((entry) => entry.state === "done" && EDITS.has(entry.command));
  }

  /** A step of the turn; whether it was one on the folder. */
  step(step: BrainStep): boolean {
    if (!onFolder(step)) return false;
    if (step.kind === "tool") {
      const program = step.command === RUN ? this.#early.shift() : undefined;
      this.#entries.push({
        callId: step.callId,
        command: step.command,
        title: splitTitle(step.title).action ?? step.command.slice(FOLDER.length),
        state: "working",
        ...(program ? { program } : {}),
      });
      return true;
    }
    const at = this.#entries.findLastIndex((entry) => entry.callId === step.callId);
    const entry = this.#entries[at];
    if (!entry) return true;
    const said = (step.ok === false ? step.message : step.gist)?.trim();
    this.#entries[at] = {
      ...entry,
      state: step.ok === false ? "failed" : "done",
      ...(said ? { said } : {}),
    };
    return true;
  }

  /** What the core tells of a program; whether it was one of this turn's. */
  run(data: WorkRunData): boolean {
    if (data.kind === "started") {
      if (!data.run || !this.#turn || data.turnId !== this.#turn) return false;
      const { runId, command } = data.run;
      const program: Program = { runId, command, lines: [], running: true, kept: [] };
      // The core starts a program within its call: the newest call to run one that has none yet.
      const at = this.#entries.findLastIndex(
        (entry) => entry.command === RUN && !entry.program && entry.state === "working",
      );
      const entry = this.#entries[at];
      if (entry) this.#entries[at] = { ...entry, program };
      else this.#early.push(program);
      return true;
    }
    const at = this.#entries.findIndex((entry) => entry.program?.runId === data.runId);
    const entry = this.#entries[at];
    if (!entry?.program) return false;
    const { program } = entry;
    this.#entries[at] = {
      ...entry,
      program:
        data.kind === "output"
          ? { ...program, lines: printed(program.lines, data.text ?? "") }
          : {
              ...program,
              running: false,
              kept: data.refused ?? [],
              ...(data.code === undefined ? {} : { code: data.code }),
              ...(data.stopped ? { stopped: true } : {}),
            },
    };
    return true;
  }

  /** Files her work changed; whether it was this turn's. */
  wrote(data: WorkFilesData): boolean {
    if (!this.#turn || data.turnId !== this.#turn) return false;
    for (const file of data.files) {
      const before = this.#files.get(file.path);
      const { path, change, to, added = 0, removed = 0 } = file;
      const now = before
        ? folded(before, file)
        : { path, change, ...(to ? { to } : {}), added, removed };
      // What she made and took away again was never there.
      if (before?.change === "added" && change === "deleted") this.#files.delete(path);
      else this.#files.set(path, now);
    }
    this.#more += data.more ?? 0;
    return true;
  }
}

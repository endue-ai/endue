/**
 * One turn of Eris's as her card shows it (FT-06, ADR 0409): the line she took in, a row per
 * component she went to, in the order she first went to it, her answer so far, and how the turn
 * ended. A row is a component, not a call: an app, a window the desk's own command names, a local
 * agent, or an endue agent. Calls to one component fold into its row. Pure: the card draws it.
 */
import type { CmdFocus } from "@endue-ai/bridge";
import type { BrainReply, BrainStep } from "../bridge/types";
import { WORK_PROVIDER } from "../work/log";
import { nameOf } from "./errand-targets";
import { type OsHint, osAppOf, osKey } from "./os-apps";
import { splitTitle } from "./row-words";

export type RowKind = "app" | "window" | "agent" | "endue";
/** `sent`: a call already sent when the turn was stopped, which cannot be taken back. */
export type RowState = "waiting" | "working" | "needs" | "done" | "failed" | "stopped" | "sent";

/** What a call goes to, as a row names it. */
export interface Component {
  key: string;
  kind: RowKind;
  name: string;
  /** The window to bring forward on a press, when the row has one. */
  window?: string;
  /** The window's title, shown with an app's name. */
  place?: string;
  /** A local agent's id (its Stop) or an endue agent's (its conversation). */
  agent?: string;
  /**
   * The app outside the desk it works in, by bundle id or name (ADR 0790, `os-apps.ts`), and one
   * of its windows by the OS's number when a call named one.
   */
  os?: string;
  osWindow?: number;
}

/**
 * What the desk knows about a call besides its step: the window and agent its arguments name and,
 * once the call answers, `failed` when its own answer says it did not get through (an endue agent's
 * turn that endue AI refused) with why; an empty reason is a failure without one.
 */
export interface Hint {
  window?: { id: string; title: string };
  agent?: { id: string; name: string };
  /** The app outside the desk, or its window, a computer call names (ADR 0790). */
  app?: OsHint;
  failed?: string;
}

/** `hint` with the window and the app an answer named (`more`) where the call named none. */
export function learnedOf(hint: Hint, more: Hint): Hint | undefined {
  const window = hint.window ? undefined : more.window;
  const app = hint.app ? undefined : more.app;
  if (!window && !app) return undefined;
  return { ...hint, ...(window ? { window } : {}), ...(app ? { app } : {}) };
}

export interface Row extends Component {
  state: RowState;
  /** The title of the row's latest call. */
  title?: string;
  calls: number;
  /** A failed call's message, first line. */
  message?: string;
  /** Milliseconds its calls took, first start to last end, once it is done. */
  took?: number;
  /** Where in its window the latest answer that said so lies (ADR 0760). */
  focus?: CmdFocus;
  /** One line of the latest answer that gave one (ADR 0760). */
  gist?: string;
  /**
   * One of its calls may have made or changed something there: its command neither only reads nor
   * only moves what a window shows (`islands/looks.ts`). Such a place holds a result (ADR 0802).
   */
  made?: true;
}

const LOCAL_AGENTS = "desk.agents.";
const ENDUE_ASK = "desk.endue.ask";
/** The row of the desk's own tools. */
const DESK_ROW = "app:desk";
/** The row of her work in a folder (ADR 0892), whose steps have a log of their own. */
export const FOLDER_ROW = `app:${WORK_PROVIDER}`;

/** The app's name as its newest titled call leads with it, when one does. */
const leadOf = (calls: readonly { title?: string }[]) =>
  calls.map((call) => splitTitle(call.title).app).findLast((app) => app !== undefined);

/** The component a call is: by its command, its provider and what its arguments name. */
export function componentOf(
  step: Pick<BrainStep, "command" | "provider">,
  hint: Hint = {},
): Component {
  const { window, agent } = hint;
  const os = osAppOf(step.command, hint.app);
  if (os)
    return {
      key: osKey(os),
      kind: "app",
      name: os.name,
      os: os.app,
      ...(os.window === undefined ? {} : { osWindow: os.window }),
    } satisfies Component;
  if (step.command.startsWith(LOCAL_AGENTS)) {
    const id = agent?.id;
    return {
      key: `agent:${id ?? "local"}`,
      kind: "agent",
      name: agent?.name ?? "Local agents",
      ...(id ? { agent: id } : {}),
    } satisfies Component;
  }
  if (step.command === ENDUE_ASK) {
    const id = agent?.id;
    return {
      key: `endue:${id ?? "endue"}`,
      kind: "endue",
      name: agent?.name ?? "endue",
      ...(id ? { agent: id } : {}),
    } satisfies Component;
  }
  if (step.provider === "desk" && window)
    return { key: `window:${window.id}`, kind: "window", name: window.title, window: window.id };
  return {
    key: `app:${step.provider}`,
    kind: "app",
    name: nameOf(step.provider),
    ...(window ? { window: window.id, place: window.title } : {}),
  } satisfies Component;
}

interface Call {
  row: string;
  command: string;
  provider: string;
  title?: string;
  start: number;
  end?: number;
  ok?: boolean;
  message?: string;
  /** Its own answer says it failed, and why: a tool result that is ok does not undo that. */
  refused?: string;
  focus?: CmdFocus;
  gist?: string;
  /** It may make or change something where it goes (`Row.made`). */
  makes?: true;
}

/** Each command's last call, in the order they were made. */
const lastOfEach = (calls: readonly Call[]): Call[] =>
  calls.filter((call, at) => !calls.slice(at + 1).some((later) => later.command === call.command));

export type Outcome = "done" | "failed" | "stopped";

export class TurnModel {
  readonly line: string;
  readonly started: number;
  answer = "";
  ended?: number;
  outcome?: Outcome;
  private readonly order: Component[] = [];
  private readonly calls = new Map<string, Call>();
  private readonly waiting = new Map<string, string>();

  /** A turn of `line`, from `now`; `about` are the windows it names, each a waiting row at once. */
  constructor(line: string, now: number, about: Component[] = []) {
    this.line = line;
    this.started = now;
    for (const c of about) this.place(c);
  }

  /**
   * A step of her loop: a call goes out, or comes back. `makes`: the call that goes out may make
   * or change something where it goes.
   */
  step(step: BrainStep, now: number, hint?: Hint, makes = false): void {
    if (this.outcome) return;
    if (step.kind === "tool") {
      if (this.calls.has(step.callId)) return;
      const who = componentOf(step, hint);
      this.place(who);
      const { command, provider, title } = step;
      this.calls.set(step.callId, {
        row: who.key,
        command,
        provider,
        start: now,
        title,
        ...(makes ? { makes: true } : {}),
      });
      return;
    }
    const call = this.calls.get(step.callId);
    if (!call || call.end !== undefined) return;
    call.end = now;
    call.ok = step.ok !== false && call.refused === undefined;
    const why = step.ok === false ? step.message : call.refused;
    if (!call.ok && why) call.message = why;
    if (step.focus) call.focus = step.focus;
    if (step.gist && call.ok) call.gist = step.gist;
  }

  /** The newest call of `command`: the one the desk starts now, as it starts them in order. */
  newest(command: string): string | undefined {
    return [...this.calls].findLast(([, c]) => c.command === command)?.[0];
  }

  /**
   * The window or agent a call of `command` names, known once the desk runs it, and whether its
   * answer says it failed. `callId` names the call when the run knows it, as calls that run
   * together answer in any order (ADR 0776). Otherwise what the arguments name goes to the newest
   * call of `command`, and an answer to the call already on the row it names.
   */
  hint(command: string, hint: Hint, callId?: string): void {
    const mine = [...this.calls.values()].filter((c) => c.command === command);
    const own = callId === undefined ? undefined : this.calls.get(callId);
    const answered =
      hint.failed === undefined
        ? undefined
        : mine.findLast((c) => c.row === componentOf(c, hint).key);
    const call = own ?? answered ?? mine.at(-1);
    if (!call) return;
    if (hint.failed !== undefined) this.refuse(call, hint.failed);
    const who = componentOf(call, hint);
    if (who.key === call.row) {
      this.place(who);
      return;
    }
    const was = call.row;
    const at = this.order.findIndex((c) => c.key === was);
    call.row = who.key;
    const left = [...this.calls.values()].some((c) => c.row === was);
    const known = this.order.some((c) => c.key === who.key);
    // The new row takes the old one's place when that one is left empty, so first contact holds.
    if (!left && at >= 0) this.order.splice(at, 1, ...(known ? [] : [who]));
    this.place(who);
  }

  /** A call of the turn waits for the person, or no longer does; the latest one still open. */
  needs(approvalId: string, waiting: boolean): void {
    if (!waiting) {
      this.waiting.delete(approvalId);
      return;
    }
    const open = [...this.calls.values()].reverse().find((c) => c.end === undefined);
    if (open) this.waiting.set(approvalId, open.row);
  }

  /** Her answer so far. */
  delta(soFar: string): void {
    if (!this.outcome) this.answer = soFar;
  }

  /** The turn ended with `reply`. */
  end(reply: Pick<BrainReply, "text" | "reason">, now: number): void {
    if (this.outcome) return;
    this.ended = now;
    this.outcome = reply.reason === "stopped" ? "stopped" : reply.reason ? "failed" : "done";
    this.waiting.clear();
    if (!reply.reason) this.answer = reply.text;
  }

  /** The rows, in the order she first went to each. */
  rows(): Row[] {
    return this.order.map((c) => this.row(c));
  }

  /** How many rows are over, of how many, and how many of them failed. */
  counts(): { over: number; total: number; failed: number; steps: number } {
    const rows = this.rows();
    const over = rows.filter((r) => r.state !== "waiting" && r.state !== "working");
    const failed = rows.filter((r) => r.state === "failed").length;
    return { over: over.length, total: rows.length, failed, steps: this.calls.size };
  }

  /** What the card announces: changes when a row's state or the turn's outcome does, not per delta. */
  key(): string {
    return [this.outcome ?? "", ...this.rows().map((r) => `${r.key}=${r.state}`)].join("|");
  }

  /** `call`'s answer says it failed: its row fails now if its result is in, else when it comes. */
  private refuse(call: Call, why: string): void {
    call.refused = why;
    if (call.end === undefined) return;
    call.ok = false;
    if (why) call.message = why;
  }

  private place(who: Component): void {
    const at = this.order.findIndex((c) => c.key === who.key);
    if (at < 0) this.order.push(who);
    else this.order[at] = { ...this.order[at], ...who } as Component;
  }

  private row(c: Component): Row {
    const calls = [...this.calls.values()].filter((call) => call.row === c.key);
    const last = calls.at(-1);
    // In a folder she looks where a file may be and tries again: only how the last call went counts.
    // Elsewhere a command she ran again and that went through then no longer fails the row (macOS
    // asked for an app, then let her): only how each command's last call went counts.
    const counted = c.key === FOLDER_ROW ? calls.slice(-1) : lastOfEach(calls);
    const failed = counted.filter((call) => call.ok === false).at(-1);
    const open = calls.some((call) => call.end === undefined);
    const needs = [...this.waiting.values()].includes(c.key);
    const ends = calls.map((call) => call.end ?? Number.NaN);
    const took =
      calls.length && !open
        ? Math.max(...ends) - Math.min(...calls.map((x) => x.start))
        : undefined;
    const row: Row = { ...c, state: "waiting", calls: calls.length };
    if (last?.title) row.title = last.title;
    // An app is named as its commands' titles name it, in the desk's language, not by its id;
    // the desk's own tools keep the one word the person chose.
    const lead = c.kind === "app" && !c.os && c.key !== DESK_ROW ? leadOf(calls) : undefined;
    if (lead) row.name = lead;
    if (failed?.message) row.message = failed.message;
    if (took !== undefined) row.took = took;
    const focus = calls.findLast((call) => call.focus)?.focus;
    const gist = calls.findLast((call) => call.gist)?.gist;
    if (focus) row.focus = focus;
    if (gist) row.gist = gist;
    if (calls.some((call) => call.makes)) row.made = true;
    if (this.outcome === "stopped" && (open || calls.length === 0))
      row.state = calls.length === 0 || c.kind === "agent" ? "stopped" : "sent";
    else if (needs) row.state = "needs";
    else if (open) row.state = this.outcome ? "failed" : "working";
    else if (calls.length === 0) row.state = this.outcome ? "stopped" : "waiting";
    else row.state = failed ? "failed" : "done";
    // A failed row names the command that failed: a later call to the same app may be another one.
    if (row.state === "failed" && failed?.title) row.title = failed.title;
    return row;
  }
}

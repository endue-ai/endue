/**
 * Her work's islands as the desk shows them (ADR 0800), worked out from what the store already
 * keeps: her tasks (`eris/tasks.ts`), the work they handed to agents (`eris/delegation.ts`) and
 * the windows each line opened (`types.ts`). A line of her work is an island while it has a window
 * of its own or a piece of work that lasts: work handed to an agent, an agent she asks, a place
 * that waits for the person or failed. Its card says the request, how it stands in one sentence
 * (the task panel's, `shell/task-detail.ts`), how far her plan is, and a row per piece of work:
 * who, what it does now, how it stands, and the island's windows it works in. A row whose window
 * she closed once her work there was done says so (ADR 0802), and the island keeps what she closed
 * and what waits for the person's word before it closes. An island whose work ended lists only
 * what the work left: its results, the answers of the work it handed off, and what failed. Its
 * card stays while it has windows, and a minute longer without any, counted from the end of its
 * last work, handed off or not, so its end is seen; the map keeps it until the person puts it
 * away (ADR 0826). An ended island where a handed piece failed and another ended well stands as
 * partly failed. Pure.
 */
import { rowGist } from "../eris/agent-steps";
import type { Helper } from "../eris/delegation";
import { lineOf, linesIn } from "../eris/task-lines";
import { type ErisTask, isOpen } from "../eris/tasks";
import { endsIn } from "../eris/threads-mount";
import type { Row } from "../eris/turn-model";
import { windowShowing } from "../shell/agent-ref";
import type { DeskState } from "../shell/state";
import {
  asksPerson,
  busy,
  type Group,
  groupOf,
  handedOf,
  lineGroupOf,
  type Summary,
  standingOf,
  stepSentence,
  summaryOf,
  type Tr,
} from "../shell/task-detail";
import { ENDUE_AGENT_VIEW } from "../system/endue-ids";
import { LOCAL_VIEW } from "../system/local-ids";
import { showsApp } from "./own";

/** How long an island with no window stays after its work ended. */
export const LINGER_MS = 60_000;

export type RowState = "working" | "waiting" | "queued" | "done" | "failed" | "stopped";

export interface IslandRow {
  key: string;
  kind: Row["kind"];
  /** Who works: the agent's or the app's name. */
  who: string;
  /** What it does now, or did. */
  what: string;
  state: RowState;
  /** The island's windows it works in. */
  windows: string[];
  /** The windows of its app she closed once her work there was done: its button reopens them. */
  closed?: string[];
  /** The view that opens its agent's window. */
  view?: string;
  /** An app's id, for its icon. */
  provider?: string;
  /** An agent's id, for its mark. */
  agent?: string;
}

/**
 * How an island stands, as its card's mark says it: the task panel's marks (`shell/task-marks.ts`),
 * and "partial" for an ended one where some handed work failed and some ended well (ADR 0826).
 */
export type IslandStatus =
  | "waiting"
  | "running"
  | "handed"
  | "done"
  | "partial"
  | "failed"
  | "stopped";

export interface Island {
  /** Its line: the key of the line's first task. */
  line: number;
  /** The number the person says to name it. */
  n: number;
  /** The task that says how the line stands: the one the task panel opens for it. */
  task: number;
  /** The request. */
  title: string;
  group: Group;
  status: IslandStatus;
  summary: Summary;
  /** Her plan: how many steps are done, of how many. */
  progress?: { done: number; total: number };
  rows: IslandRow[];
  /** Every window the line opened that is still open on the desktop in front. */
  windows: string[];
  /** The windows her work is done with that wait for the person's word before they close. */
  spare: string[];
  /** The windows she closed and said so, the last first: the card's button reopens them. */
  closed: string[];
}

const ROW_STATE: Record<Row["state"], RowState> = {
  waiting: "queued",
  working: "working",
  needs: "waiting",
  done: "done",
  failed: "failed",
  stopped: "stopped",
  sent: "done",
};

function helperState(h: Helper): RowState {
  if (asksPerson(h)) return "waiting";
  if (h.state === "queued") return "queued";
  if (h.state === "running") return "working";
  if (h.state === "done" || h.state === "stopped") return h.state;
  return "failed";
}

const APP = "app:";
const viewOf = (h: Pick<Helper, "source" | "agent">) =>
  `${h.source === "local" ? LOCAL_VIEW : ENDUE_AGENT_VIEW}${h.agent}`;

/** A row of a task's place, with the island's windows it ends on. */
function placeRow(s: DeskState, row: Row, mine: readonly string[]): IslandRow {
  const provider = row.kind === "app" && row.key.startsWith(APP) ? row.key.slice(APP.length) : "";
  const ends = endsIn(s, {
    ...(row.window ? { window: row.window } : {}),
    ...(provider ? { provider } : {}),
  });
  // An app's place with no window named works in every window of the app, its later ones too.
  const works = (id: string) =>
    ends(id) || (!!provider && !row.window && showsApp(s, id, provider));
  return {
    key: row.key,
    kind: row.kind,
    who: row.name,
    // Once done, what it found (ADR 0760), else how it stands.
    what: (row.state === "done" && row.gist?.trim()) || stepSentence(s.lang, row),
    state: ROW_STATE[row.state],
    windows: mine.filter(works),
    ...(provider ? { provider } : {}),
    ...(row.agent ? { agent: row.agent } : {}),
  };
}

function handedRow(s: DeskState, h: Helper, mine: readonly string[]): IslandRow {
  const view = viewOf(h);
  const window = windowShowing(s, view);
  return {
    key: `handed:${h.id}`,
    kind: h.source === "local" ? "agent" : "endue",
    who: h.name,
    what: rowGist(s, h) ?? h.task,
    state: helperState(h),
    windows: window && mine.includes(window) ? [window] : [],
    view,
    agent: h.agent,
  };
}

/** The island's windows a place of line `line` that waits for the person works in. */
export function waitingWindows(s: DeskState, line: number, mine: readonly string[]): string[] {
  const rows = s.erisTasks
    .filter((t) => lineOf(t) === line)
    .flatMap((t) => t.steps ?? [])
    .filter((r) => r.state === "needs");
  return [...new Set(rows.flatMap((r) => placeRow(s, r, mine).windows))];
}

/**
 * A place lasts: an agent she asks, one with a window of the island or one she closed, one that
 * waits or failed.
 */
const lasts = (row: IslandRow) =>
  row.kind === "agent" ||
  row.kind === "endue" ||
  row.windows.length > 0 ||
  !!row.closed?.length ||
  row.state === "waiting" ||
  row.state === "failed";

/**
 * What an ended line's work left: a place with a window of the island, the answer of work it handed
 * off (its row opens the agent's window), and one that failed.
 */
const left = (row: IslandRow) =>
  row.windows.length > 0 || row.state === "failed" || (!!row.view && row.state === "done");

/** The task of `line` that says how the line stands: the one that waits, else works, else the last. */
function leadOf(line: readonly ErisTask[], helpers: readonly Helper[]): ErisTask {
  const by = (g: Group) => line.find((t) => groupOf(t, helpers) === g);
  return by("waiting") ?? by("running") ?? by("handed") ?? (line.at(-1) as ErisTask);
}

/**
 * How a line listed in `group` stands, by how its lead task ended and the work it handed off, each
 * piece as the last work handed over from it ended: one that failed fails the island, though her
 * turn ended well, unless another ended well; then it partly failed.
 */
function statusOf(group: Group, lead: ErisTask, handed: readonly Helper[]): IslandStatus {
  if (group !== "ended") return group;
  if (lead.state === "failed" || lead.state === "stopped") return lead.state;
  const after = new Set(handed.map((h) => h.follows?.task));
  const ends = handed.filter((h) => !after.has(h.id)).map(helperState);
  if (!ends.includes("failed")) return "done";
  return ends.includes("done") ? "partial" : "failed";
}

/** When line `line` ended: its last task, or the last of the work its tasks handed off. */
function endOf(line: readonly ErisTask[], helpers: readonly Helper[]): number {
  const handed = line.flatMap((t) => handedOf(t, helpers)).map((h) => h.endedAt ?? 0);
  return Math.max(...line.map((t) => t.endedAt ?? t.startedAt), ...handed);
}

const ORDER: Group[] = ["waiting", "running", "handed", "ended"];

/**
 * The islands of the desk now: what waits for the person first, then what works, then what ended.
 * `titleOf` names a window no row of the line works in. With `keep`, as the map lists them, an
 * ended island with no window stays past its minute, until the person puts it away.
 */
export function islandsOf(
  s: DeskState,
  tr: Tr,
  now: number,
  titleOf: (window: string) => string = (id) => id,
  { keep = false }: { keep?: boolean } = {},
): Island[] {
  const here = new Set((s.wm.windows[s.wm.here] ?? []).map((w) => w.id));
  const islands: Island[] = [];
  for (const line of linesIn(s.erisTasks)) {
    const first = line[0];
    if (!first) continue;
    const id = lineOf(first);
    if (s.islands.gone.includes(id)) continue;
    const mine = Object.entries(s.islands.owned)
      .filter(([window, o]) => o.line === id && here.has(window))
      .map(([id]) => id);
    const rows = new Map<string, IslandRow>();
    const handed = line.flatMap((t) => handedOf(t, s.helpers));
    for (const t of line) for (const r of t.steps ?? []) rows.set(r.key, placeRow(s, r, mine));
    for (const h of handed) rows.set(`handed:${h.id}`, handedRow(s, h, mine));
    // What she closed and said so: each on the row of its app, else on a row of its own.
    const closed = s.islands.closed.filter((c) => c.line === id && !c.quiet);
    for (const c of closed) {
      const row = c.app ? rows.get(`${APP}${c.app}`) : undefined;
      if (row) row.closed = [...(row.closed ?? []), c.id];
      else
        rows.set(`closed:${c.id}`, {
          key: `closed:${c.id}`,
          kind: "window",
          who: c.title,
          what: "",
          state: "done",
          windows: [],
          closed: [c.id],
          ...(c.app ? { provider: c.app } : {}),
        });
    }
    const lasting = [...rows.values()].filter(lasts);
    const shown = new Set(lasting.flatMap((r) => r.windows));
    for (const window of mine.filter((w) => !shown.has(w)))
      lasting.push({
        key: `window:${window}`,
        kind: "window",
        who: titleOf(window),
        what: "",
        state: "done",
        windows: [window],
      });
    if (!lasting.length) continue;
    const group = lineGroupOf(line, s.helpers);
    const gone = group === "ended" && !mine.length && now - endOf(line, s.helpers) >= LINGER_MS;
    if (gone && !keep) continue;
    const kept = group === "ended" ? lasting.filter(left) : lasting;
    const lead = leadOf(line, s.helpers);
    const leadHanded = handedOf(lead, s.helpers);
    const standing = standingOf(lead, leadHanded);
    const working = isOpen(lead) || leadHanded.some(busy);
    islands.push({
      line: id,
      n: lead.n,
      task: lead.key,
      title: first.line,
      group,
      status: statusOf(group, lead, leadHanded),
      summary: summaryOf(s.lang, tr, lead, leadHanded, now),
      ...(working && standing.total
        ? { progress: { done: standing.done ?? 0, total: standing.total } }
        : {}),
      rows: kept,
      windows: mine,
      spare: s.islands.spare.filter((window) => mine.includes(window)),
      closed: closed.map((c) => c.id),
    });
  }
  return islands.sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group) || a.line - b.line);
}

/** When the islands change by time alone next: an ended one with no window goes. */
export function nextChange(s: DeskState, now: number): number | undefined {
  const times = linesIn(s.erisTasks)
    .filter((line) => lineGroupOf(line, s.helpers) === "ended")
    .map((line) => endOf(line, s.helpers) + LINGER_MS)
    .filter((at) => at > now);
  return times.length ? Math.min(...times) : undefined;
}

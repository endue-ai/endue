/**
 * The person's protocols (ADR 0622): a phrase they named for a run of steps ("작업 모드"), kept in
 * the desk setting `desk.eris.protocols` on this computer. A step is a line for Eris (a spoken
 * command runs through her short-line path with no brain), a routine, or a task for an agent; any
 * step may go on when it fails. This reads what the setting holds, finds the phrase a line says,
 * and finds "<routine name> 실행" and its like. It touches no bridge. A skill (ADR 0833) is a
 * protocol of steps on the computer (`act`), learned from one demonstration or from a way of
 * Eris's own that worked, with blanks for the values that change each time.
 */

export const PROTOCOLS = "desk.eris.protocols";
/** The core's answer to whether a line is a built-in spoken command or a shortcut's phrase. */
export const VOICE_KNOWS = "desk.voice.knows";
export const MAX_PHRASES = 50;
export const MAX_STEPS = 16;
export const MAX_PHRASE = 60;
/** A skill's steps on the computer (ADR 0833): as many as computer.steps.run takes. */
export const MAX_ACTS = 50;
const MAX_TEXT = 2000;

/** What a step on the computer does (`ComputerStepAct`). */
export type Act = "open" | "press" | "set" | "keys";
const ACTS: readonly Act[] = ["open", "press", "set", "keys"];

/**
 * A step on the computer (ADR 0833), as computer.steps.run takes it: its app by bundle id and
 * name, its element by role and title, never a point. `blank` names the blank whose value fills
 * `value` each time it runs; `value` is then the one shown.
 */
export interface ActStep {
  kind: "act";
  act: Act;
  app: string;
  name: string;
  role?: string;
  title?: string;
  value?: string;
  keys?: string[];
  blank?: string;
}

export type Step = (
  | { kind: "line"; text: string }
  | { kind: "routine"; id: string; name: string }
  | { kind: "agent"; source: "local" | "endue"; agent: string; name: string; task: string }
  | ActStep
) & { goOn?: boolean };

/** What a blank holds: a date and a week fill themselves from today; the rest are asked. */
export type BlankKind = "date" | "week" | "number" | "amount" | "text";
const BLANK_KINDS: readonly BlankKind[] = ["date", "week", "number", "amount", "text"];

/** A value that changes each time a skill runs (ADR 0833): its name, kind and the value shown. */
export interface Blank {
  name: string;
  kind: BlankKind;
  example: string;
}

export interface Protocol {
  phrase: string;
  steps: Step[];
  /** The person let it win over a built-in command or a shortcut phrase that says the same. */
  wins?: boolean;
  /** A skill's blanks (ADR 0833). */
  blanks?: Blank[];
}

const text = (value: unknown, max = MAX_TEXT) =>
  typeof value === "string" && value.trim() && value.length <= max ? value.trim() : undefined;

function stepOf(raw: unknown): Step | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const goOn = r.goOn === true ? { goOn: true } : {};
  if (r.kind === "line") {
    const line = text(r.text);
    return line ? { kind: "line", text: line, ...goOn } : undefined;
  }
  if (r.kind === "routine") {
    const [id, name] = [text(r.id, 200), text(r.name, 200)];
    return id && name ? { kind: "routine", id, name, ...goOn } : undefined;
  }
  if (r.kind === "act") return actOf(r, goOn);
  if (r.kind === "agent" && (r.source === "local" || r.source === "endue")) {
    const [agent, name, task] = [text(r.agent, 128), text(r.name, 200), text(r.task)];
    return agent && name && task
      ? { kind: "agent", source: r.source, agent, name, task, ...goOn }
      : undefined;
  }
  return undefined;
}

/** A step on the computer, well formed, or undefined. */
function actOf(r: Record<string, unknown>, goOn: { goOn?: boolean }): ActStep | undefined {
  const act = ACTS.find((a) => a === r.act);
  const [app, name] = [text(r.app, 255), text(r.name, 200)];
  if (!act || !app || !name) return undefined;
  const role = text(r.role, 64);
  const title = text(r.title, 500);
  const blank = text(r.blank, 40);
  const value = typeof r.value === "string" && r.value.length <= MAX_TEXT ? r.value : undefined;
  const keys = Array.isArray(r.keys)
    ? r.keys.filter((k): k is string => typeof k === "string" && !!k.trim() && k.length <= 64)
    : [];
  return {
    kind: "act",
    act,
    app,
    name,
    ...(role ? { role } : {}),
    ...(title ? { title } : {}),
    ...(value !== undefined ? { value } : {}),
    ...(keys.length > 0 ? { keys: keys.slice(0, 16) } : {}),
    ...(blank ? { blank } : {}),
    ...goOn,
  };
}

/** A skill's blanks that are well formed, each named once. */
function blanksOf(value: unknown): Blank[] {
  if (!Array.isArray(value)) return [];
  const kept: Blank[] = [];
  for (const raw of value) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const name = text(r.name, 40);
    const kind = BLANK_KINDS.find((k) => k === r.kind);
    const example = typeof r.example === "string" ? r.example.slice(0, MAX_TEXT) : "";
    if (name && kind && !kept.some((b) => b.name === name)) kept.push({ name, kind, example });
  }
  return kept;
}

/** What `desk.eris.protocols` holds that is well formed; the rest is left out. */
export function protocolsOf(value: unknown): Protocol[] {
  if (!Array.isArray(value)) return [];
  const kept: Protocol[] = [];
  for (const raw of value) {
    if (kept.length >= MAX_PHRASES) break;
    const r = (raw ?? {}) as Record<string, unknown>;
    const phrase = text(r.phrase, MAX_PHRASE);
    const steps = Array.isArray(r.steps) ? r.steps.map(stepOf) : [];
    const most = steps.some((s) => s?.kind === "act") ? MAX_ACTS : MAX_STEPS;
    if (!phrase || steps.length === 0 || steps.length > most) continue;
    if (steps.some((s) => !s)) continue;
    const blanks = blanksOf(r.blanks);
    kept.push({
      phrase,
      steps: steps as Step[],
      ...(r.wins === true ? { wins: true } : {}),
      ...(blanks.length > 0 ? { blanks } : {}),
    });
  }
  return kept;
}

/** Words a request may end with ("작업 모드 시작해"), which do not change the phrase. */
const ENDINGS = [
  "시작해줘",
  "시작해",
  "시작",
  "실행해줘",
  "실행해",
  "해줘",
  "해",
  "please",
  "now",
  "お願い",
  "开始",
  "s'il te plaît",
  "bitte",
];

const wide = (end: string) => /[^ -~]/u.test(end);

/** A line as a phrase compares: lower case, no spaces, no closing punctuation, no request ending. */
export function phraseKey(line: string): string {
  let key = line
    .toLowerCase()
    .replace(/[.,!?~…。！？、，]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  for (const end of ENDINGS)
    if (!wide(end) && key.endsWith(` ${end}`)) key = key.slice(0, -end.length);
  // Words of the wide scripts end a line with or without a space ("시작해 줘", "시작해줘").
  let flat = key.replace(/\s+/gu, "");
  for (const end of ENDINGS.filter(wide).map((e) => e.replace(/\s+/gu, "")))
    if (flat.length > end.length && flat.endsWith(end)) flat = flat.slice(0, -end.length);
  return flat;
}

/** The protocol whose phrase is the whole of `line`. */
export function protocolOf(line: string, protocols: readonly Protocol[]): Protocol | undefined {
  const key = phraseKey(line);
  if (!key) return undefined;
  return protocols.find((p) => phraseKey(p.phrase) === key);
}

/** "<name> 실행", "run <name>" and their like: the routine name the line runs, if it says one. */
export function routineRunOf(line: string): string | undefined {
  const t = line.trim().replace(/[.!?。！？]+$/u, "");
  const after = /^(?:(?:run|start|lance|lancer|starte|starten)\s+|(?:运行|执行)\s*)(.+)$/iu.exec(t);
  if (after?.[1]) return after[1].trim();
  const before = /^(.+?)\s*(?:실행해\s*줘|실행해|실행|돌려\s*줘|돌려|実行して|実行|运行)$/u.exec(t);
  return before?.[1]?.trim() || undefined;
}

export interface RoutineName {
  id: string;
  name: string;
}

/** The routines a name means: one, or several when they share it, or none. */
export function routinesNamed(name: string, routines: readonly RoutineName[]): RoutineName[] {
  const key = phraseKey(name);
  return routines.filter((r) => phraseKey(r.name) === key);
}

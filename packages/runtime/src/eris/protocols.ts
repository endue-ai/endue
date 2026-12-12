/**
 * The person's protocols (ADR 0622): a phrase they named for a run of steps ("작업 모드"), kept in
 * the desk setting `desk.eris.protocols` on this computer. A step is a line for Eris (a spoken
 * command runs through her short-line path with no brain), a routine, or a task for an agent; any
 * step may go on when it fails. This reads what the setting holds, finds the phrase a line says,
 * and finds "<routine name> 실행" and its like. It touches no bridge.
 */

export const PROTOCOLS = "desk.eris.protocols";
/** The core's answer to whether a line is a built-in spoken command or a shortcut's phrase. */
export const VOICE_KNOWS = "desk.voice.knows";
export const MAX_PHRASES = 50;
export const MAX_STEPS = 16;
export const MAX_PHRASE = 60;
const MAX_TEXT = 2000;

export type Step = (
  | { kind: "line"; text: string }
  | { kind: "routine"; id: string; name: string }
  | { kind: "agent"; source: "local" | "endue"; agent: string; name: string; task: string }
) & { goOn?: boolean };

export interface Protocol {
  phrase: string;
  steps: Step[];
  /** The person let it win over a built-in command or a shortcut phrase that says the same. */
  wins?: boolean;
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
  if (r.kind === "agent" && (r.source === "local" || r.source === "endue")) {
    const [agent, name, task] = [text(r.agent, 128), text(r.name, 200), text(r.task)];
    return agent && name && task
      ? { kind: "agent", source: r.source, agent, name, task, ...goOn }
      : undefined;
  }
  return undefined;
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
    if (!phrase || steps.length === 0 || steps.length > MAX_STEPS) continue;
    if (steps.some((s) => !s)) continue;
    kept.push({ phrase, steps: steps as Step[], ...(r.wins === true ? { wins: true } : {}) });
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

/**
 * Teaching a protocol in words (ADR 0622): "작업 모드라고 하면 터미널 열어, 방해 금지 켜, 그리고
 * codex에게 테스트 돌려 달라고 해", "when I say work mode, open Terminal, then …", and the like in
 * the desk's six languages. The steps split at commas and "그리고 / then / それから / 然后 / puis /
 * dann"; each is a routine named with a run word, a task for an agent named first ("codex에게 …",
 * "ask codex to …"), or else a line for Eris. "실패해도 계속" / "even if it fails" lets a step go on.
 * The same reading serves Settings, one step per line.
 */
import type { Language } from "@endue-ai/bridge";
import {
  MAX_PHRASE,
  MAX_STEPS,
  phraseKey,
  type RoutineName,
  routineRunOf,
  routinesNamed,
  type Step,
} from "./protocols";
import { actText } from "./skill-words";

export interface Teaching {
  phrase: string;
  steps: string[];
  /** "그래도 이걸로" / "use mine anyway": the phrase wins over what it clashes with. */
  wins: boolean;
}

export interface Known {
  routines: readonly RoutineName[];
  agents: readonly { source: "local" | "endue"; id: string; name: string }[];
}

const TEACH = [
  /^(.{1,60}?)\s*(?:이?라고|이?라\s*고)\s*(?:하면|말하면)\s*[,，]?\s*(.+)$/u,
  /^(?:when|whenever|if)\s+i\s+say\s+["“]?(.{1,60}?)["”]?\s*[,，:]\s*(.+)$/iu,
  /^(.{1,60}?)\s*(?:と言ったら|って言ったら)\s*[、,，]?\s*(.+)$/u,
  /^(?:我说|当我说)\s*["“]?(.{1,60}?)["”]?\s*(?:(?:的时候|时)\s*[,，]?|[,，])\s*(?:就)?\s*(.+)$/u,
  /^quand\s+je\s+dis\s+["“«]?\s*(.{1,60}?)\s*["”»]?\s*[,，:]\s*(.+)$/iu,
  /^wenn\s+ich\s+["“„]?(.{1,60}?)["”“]?\s+sage\s*[,，:]\s*(.+)$/iu,
];
const WINS =
  /(?:그래도\s*이걸로|그래도\s*내\s*걸로|use mine anyway|mine wins|それでもこれで|还是用我的|quand même le mien|trotzdem meins)[.!。]?$/iu;
const SPLIT =
  /\s*(?:[,，、;；]|그리고|그다음에?|다음에|\bthen\b|\band then\b|それから|然后|\bpuis\b|\bensuite\b|\bdann\b)\s*/iu;
const GO_ON =
  /\s*(?:실패해도\s*계속|even if it fails|失敗しても続けて|失败也继续|même si ça échoue|auch wenn es fehlschlägt)\s*/iu;
/** Her own words: a phrase cannot be one, or her answers and stop would stop working. */
const OWN = new Set(
  "응 네 예 아니 아니요 나중에 다해 전부 멈춰 전부멈춰 멈춰 재개해 취소 yes no later stop resume cancel all はい いいえ 好 不 oui non ja nein".split(
    " ",
  ),
);

/** Why a teaching cannot be kept, or undefined when it can. */
export type Refusal = "noSteps" | "tooMany" | "own" | "long";

/** The phrase and the steps a teaching line says, or undefined when it teaches nothing. */
export function teachingOf(line: string): Teaching | undefined {
  let rest = line.trim();
  const wins = WINS.test(rest);
  if (wins) rest = rest.replace(WINS, "").replace(/[,，\s]+$/u, "");
  for (const pattern of TEACH) {
    const m = pattern.exec(rest);
    if (!m?.[1] || !m[2]) continue;
    const phrase = m[1].trim().replace(/^["“'‘]|["”'’]$/gu, "");
    const steps = splitSteps(m[2]);
    return { phrase, steps, wins };
  }
  return undefined;
}

/** The steps in `text`, at commas and "then"-words; a trailing full stop goes. */
export function splitSteps(text: string): string[] {
  return text
    .replace(/[.。]+$/u, "")
    .split(SPLIT)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function refusalOf(teaching: Teaching): Refusal | undefined {
  if (teaching.steps.length === 0) return "noSteps";
  if (teaching.steps.length > MAX_STEPS) return "tooMany";
  if (teaching.phrase.length > MAX_PHRASE) return "long";
  if (OWN.has(phraseKey(teaching.phrase))) return "own";
  return undefined;
}

/** "<agent>에게 <task>" and its like for one agent's name: the task, if the step gives it one. */
const escaped = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
const agentForms = (name: string) =>
  [
    `^${name}\\s*(?:에게|한테|께)\\s*(.+)$`,
    `^(?:ask|tell|have)\\s+${name}\\s+(?:to\\s+)?(.+)$`,
    `^${name}\\s*に\\s*(.+)$`,
    `^(?:让|叫)\\s*${name}\\s*(.+)$`,
    `^demande\\s+à\\s+${name}\\s+(?:de\\s+|d['’])?(.+)$`,
    `^sag\\s+${name}\\s*,?\\s*(.+)$`,
  ].map((form) => new RegExp(form, "iu"));
const taskFor = (said: string, name: string) =>
  agentForms(escaped(name))
    .map((form) => form.exec(said)?.[1]?.trim())
    .find(Boolean);
const GO_ON_WORDS: Record<Language, string> = {
  ko: "실패해도 계속",
  en: "even if it fails",
  ja: "失敗しても続けて",
  zh: "失败也继续",
  fr: "même si ça échoue",
  de: "auch wenn es fehlschlägt",
};

/** What one step is: a routine run, an agent's task, or a line for Eris. */
export function stepOf(raw: string, known: Known): Step {
  const goOn = GO_ON.test(raw);
  const said = raw
    .replace(GO_ON, " ")
    .replace(/[\s,，—-]+$/u, "")
    .trim();
  const more = goOn ? { goOn: true } : {};
  const run = routineRunOf(said);
  const [routine] = run ? routinesNamed(run, known.routines) : [];
  if (routine) return { kind: "routine", id: routine.id, name: routine.name, ...more };
  // A longer name first, so "Codex" is not read as "Code" with an "x".
  const agents = [...known.agents].sort((a, b) => b.name.length - a.name.length);
  for (const agent of agents) {
    const task = taskFor(said, agent.name) ?? taskFor(said, agent.id);
    if (task)
      return {
        kind: "agent",
        source: agent.source,
        agent: agent.id,
        name: agent.name,
        task,
        ...more,
      };
  }
  return { kind: "line", text: said, ...more };
}

/**
 * A step in words of `lang`, as Settings lists it and she reads it back; `stepOf` reads it again,
 * but for a step on the computer (ADR 0833), which is said and never read back.
 */
export function stepText(step: Step, lang: Language): string {
  if (step.kind === "act") return actText(step, lang);
  const { name } = step.kind === "line" ? { name: "" } : step;
  const routine: Record<Language, string> = {
    ko: `${name} 실행`,
    en: `run ${name}`,
    ja: `${name} 実行`,
    zh: `运行 ${name}`,
    fr: `lance ${name}`,
    de: `starte ${name}`,
  };
  const task = step.kind === "agent" ? step.task : "";
  const agent: Record<Language, string> = {
    ko: `${name}에게 ${task}`,
    en: `ask ${name} to ${task}`,
    ja: `${name}に${task}`,
    zh: `让${name}${task}`,
    fr: `demande à ${name} de ${task}`,
    de: `sag ${name}, ${task}`,
  };
  const base =
    step.kind === "line" ? step.text : step.kind === "routine" ? routine[lang] : agent[lang];
  return step.goOn ? `${base} — ${GO_ON_WORDS[lang]}` : base;
}

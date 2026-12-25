/**
 * Which Claude Code and Codex sessions already hold a piece of work (CX-01): Eris reads them before
 * she hands work over, so a program continues where it left off instead of starting again. Read
 * from agents.sessions alone (each program's newest local sessions), ranked here by the request's
 * words in the title, the folder and branch, and how recently it was active.
 */
import type { LocalAgentId, LocalAgentSession } from "@endue-ai/bridge";
import type { LocalAgentsBridge } from "../bridge/types";
import { isLocalAgent } from "./local-ids";

/** How many of each program's newest sessions are read. */
export const READ = 200;
/** A session active this long ago counts half as recent. */
const HALF_LIFE_MS = 7 * 24 * 3_600_000;
const WEIGHT = { words: 0.5, folder: 0.25, branch: 0.15, recent: 0.1 };

export interface FindAsk {
  words: string;
  agent?: LocalAgentId;
  folder?: string;
  branch?: string;
  limit: number;
}

export interface FoundSession {
  sessionId: string;
  title: string;
  /** The folder the session ran in, where a run that continues it runs. */
  cwd?: string;
  projectRoot?: string;
  branch?: string;
  activeAt: string;
  model?: string;
  /** 0 to 1: how well the session fits the request. */
  score: number;
  /** Short reasons, for Eris to say why she continues it. */
  why: string[];
  /** A run of the desk works in it now: one writer per session. */
  running?: true;
}

// Korean endings a word of a request carries that its title does not: particles and the like.
const PARTICLES = [
  "에서는",
  "에서",
  "으로",
  "까지",
  "부터",
  "하고",
  "이랑",
  "처럼",
  "에게",
  "한테",
  "을",
  "를",
  "이",
  "가",
  "은",
  "는",
  "에",
  "로",
  "와",
  "과",
  "랑",
  "도",
  "만",
  "의",
];
// Words that say nothing about which work: the agents' names, asking, time and pointing words.
const FILLER = new Set([
  "the",
  "a",
  "an",
  "to",
  "and",
  "of",
  "in",
  "on",
  "for",
  "with",
  "it",
  "this",
  "that",
  "my",
  "please",
  "yesterday",
  "today",
  "continue",
  "finish",
  "claude",
  "code",
  "codex",
  "어제",
  "오늘",
  "아까",
  "하던",
  "했던",
  "하던거",
  "그거",
  "이거",
  "거",
  "것",
  "좀",
  "다시",
  "계속",
  "이어서",
  "마무리",
  "마무리해",
  "해줘",
  "해",
  "줘",
  "클로드",
  "코덱스",
]);

const HANGUL = /[가-힣]/;

/** The words of a line that can name its work: lower case, particles off, two characters or more. */
export function wordsOf(line: string): string[] {
  const out: string[] = [];
  for (const raw of line.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    let word = raw;
    if (HANGUL.test(word))
      for (const ending of PARTICLES)
        if (word.length > ending.length + 1 && word.endsWith(ending)) {
          word = word.slice(0, -ending.length);
          break;
        }
    if (word.length >= 2 && !FILLER.has(word) && !FILLER.has(raw) && !out.includes(word))
      out.push(word);
  }
  return out;
}

/** Whether a request's word names a title's word: one begins the other and is at least half as
 * long ("tests" and "test", "notify" and "notification"; never "upload" and "up"). */
function names(want: string, have: string): boolean {
  const [short, long] = want.length <= have.length ? [want, have] : [have, want];
  return long.startsWith(short) && short.length >= Math.max(2, Math.ceil(long.length / 2));
}

const trimEnd = (path: string) => path.replace(/[\\/]+$/, "");

/** Whether `path` is `folder` or inside it; `~/x` matches any home's `x`. */
export function within(path: string | undefined, folder: string): boolean {
  if (!path) return false;
  const p = trimEnd(path);
  const f = trimEnd(folder);
  if (f === "~" || f === "") return false;
  if (f.startsWith("~/")) {
    const tail = f.slice(1);
    return p.endsWith(tail) || p.includes(`${tail}/`);
  }
  return p === f || p.startsWith(`${f}/`);
}

function ago(ms: number): string {
  const hours = ms / 3_600_000;
  if (hours < 1) return "active within the hour";
  if (hours < 24) return `active ${Math.round(hours)} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "active yesterday" : `active ${days} days ago`;
}

/** How one session fits the request, or undefined when nothing ties it to it. */
export function rank(
  session: LocalAgentSession,
  ask: Omit<FindAsk, "limit" | "agent">,
  now: number,
): Pick<FoundSession, "score" | "why"> | undefined {
  const want = wordsOf(ask.words);
  const title = wordsOf(session.title);
  const preview = wordsOf(session.preview ?? "");
  const inTitle = want.filter((w) => title.some((t) => names(w, t)));
  const inPreview = want.filter((w) => !inTitle.includes(w) && preview.some((t) => names(w, t)));
  const words = want.length ? (inTitle.length + inPreview.length * 0.5) / want.length : 0;
  const folder =
    ask.folder !== undefined &&
    (within(session.projectRoot, ask.folder) || within(session.cwd, ask.folder));
  const branch = Boolean(ask.branch && session.branch === ask.branch);
  if (!words && !folder && !branch) return undefined;
  const age = Math.max(0, now - Date.parse(session.updatedAt));
  const recent = Number.isFinite(age) ? 0.5 ** (age / HALF_LIFE_MS) : 0;
  const score =
    WEIGHT.words * words +
    WEIGHT.folder * Number(folder) +
    WEIGHT.branch * Number(branch) +
    WEIGHT.recent * recent;
  const why: string[] = [];
  if (inTitle.length) why.push(`its title has ${inTitle.map((w) => `"${w}"`).join(", ")}`);
  if (inPreview.length) why.push(`it was asked about ${inPreview.map((w) => `"${w}"`).join(", ")}`);
  if (folder) why.push("same project");
  if (branch) why.push("same branch");
  if (Number.isFinite(age)) why.push(ago(age));
  return { score: Math.round(score * 1000) / 1000, why };
}

/** Each program's sessions that hold the work, best first; programs the core did not find, none. */
export async function findSessions(
  bridge: LocalAgentsBridge,
  ask: FindAsk,
  now: number,
  running: ReadonlySet<string> = new Set(),
): Promise<Partial<Record<LocalAgentId, FoundSession[]>>> {
  const found = (await bridge.list()).map((a) => a.id).filter(isLocalAgent);
  const agents = ask.agent ? found.filter((id) => id === ask.agent) : found;
  const out: Partial<Record<LocalAgentId, FoundSession[]>> = {};
  for (const agent of agents) {
    const page = await bridge.sessions(agent, { from: "local", limit: READ, sortBy: "updated" });
    out[agent] = page.sessions
      .flatMap((s): FoundSession[] => {
        if (s.archived) return [];
        const fit = rank(s, ask, now);
        if (!fit) return [];
        return [
          {
            sessionId: s.id,
            title: s.title,
            ...(s.cwd ? { cwd: s.cwd } : {}),
            ...(s.projectRoot ? { projectRoot: s.projectRoot } : {}),
            ...(s.branch ? { branch: s.branch } : {}),
            activeAt: s.updatedAt,
            ...(s.model ? { model: s.model } : {}),
            ...fit,
            ...(running.has(s.id) ? { running: true as const } : {}),
          },
        ];
      })
      .sort((a, b) => b.score - a.score || (a.activeAt < b.activeAt ? 1 : -1))
      .slice(0, ask.limit);
  }
  return out;
}

/**
 * Her question about a command line that waits for the person (ADR 0892), as she says it: the line
 * and the folder it runs in, then what about it is theirs to decide (what it deletes or sends, the
 * rights it takes, the hosts and files beyond the folder), then what she says it is for.
 */
import type { ApprovalWait, ApprovalWork, Language, PermApprovalData } from "@endue-ai/bridge";
import { baseName } from "../buffers";
import { type WorkKey, workText } from "./copy";

/** What nothing takes back once it ran: it takes the number on screen, never a yes alone. */
const GRAVE = new Set<ApprovalWait>(["deletes", "discards", "sends", "elevates", "system"]);

/** The waits that say themselves; `outside` is said by its hosts and paths, `level` is no reason. */
const SAYS: Partial<Record<ApprovalWait, WorkKey>> = {
  elevates: "ask.elevates",
  system: "ask.system",
  deletes: "ask.deletes",
  discards: "ask.discards",
  sends: "ask.sends",
  unconfined: "ask.unconfined",
  rule: "ask.rule",
};

/** The most of a command she says aloud, and the most names of one kind. */
const SAID = 80;
const NAMED = 3;

export const grave = (work: ApprovalWork): boolean => work.waits.some((wait) => GRAVE.has(wait));

/** Up to three names as a sentence lists them, and how many more there are. */
function names(lang: Language, all: readonly string[]): string {
  const shown = all.length > NAMED + 1 ? all.slice(0, NAMED) : [...all];
  const more = all.length - shown.length;
  if (more > 0) shown.push(workText(lang, "ask.others", { count: more }));
  return new Intl.ListFormat(lang, { type: "conjunction" }).format(shown);
}

/** What about the line the person decides, a sentence each, and her reason last. */
function reasons(lang: Language, work: ApprovalWork): string[] {
  const said = work.waits.flatMap((wait) => {
    const key = SAYS[wait];
    return key ? [workText(lang, key)] : [];
  });
  if (work.hosts?.length) {
    const hosts = work.hosts.map((h) => (h === "localhost" ? workText(lang, "ask.local") : h));
    said.push(workText(lang, "ask.hosts", { hosts: names(lang, hosts) }));
  }
  if (work.write?.length)
    said.push(workText(lang, "ask.writes", { paths: names(lang, work.write) }));
  if (work.read?.length) said.push(workText(lang, "ask.reads", { paths: names(lang, work.read) }));
  if (work.why) said.push(workText(lang, "ask.why", { why: work.why }));
  return said;
}

export interface WorkQuestion {
  /** The question, as she says it. */
  line: string;
  /** A command too long to say: the question where all of it is in sight, and all of it. */
  whole?: { line: string; text: string };
}

/** The question for a held command line; undefined for any other held call. */
export function workQuestion(lang: Language, data: PermApprovalData): WorkQuestion | undefined {
  const { work } = data;
  if (!work) return undefined;
  const text = (data.preview?.text ?? data.target).trim();
  // Its first line, by whole characters; the mark that it goes on is not said.
  const first = [...(text.split("\n", 1)[0] ?? "").replace(/\s*\\?\s*$/, "")];
  const cut = first.length > SAID || text.includes("\n");
  const command = cut ? `${first.slice(0, SAID).join("").trimEnd()}…` : text;
  const ask = workText(lang, "ask.run", { command, folder: baseName(work.folder) || work.folder });
  const why = reasons(lang, work);
  const line = [ask, ...why].join(" ");
  if (!cut) return { line };
  return { line: [ask, workText(lang, "ask.cut"), ...why].join(" "), whole: { line, text } };
}

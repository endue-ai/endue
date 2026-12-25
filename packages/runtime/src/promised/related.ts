/**
 * What the person's own files already say about a promise (ADR 0951): the last quote to the same
 * company, a price list. The desk's index and this computer's find them by the promise's words, and
 * the desk reads the few that fit, only in the folders the person let it read when they turned this
 * on. A file it may not read, or cannot, is passed over: the draft then leaves blank what it lacks.
 */
import type { BridgeClient, PersonRef } from "@endue-ai/bridge";
import type { Commands } from "../commands";
import type { CallPromise } from "../subtitles/promises";
import { nameOf } from "./people";

const TEXT = "desk.documents.text";
/** Where earlier files are read: the person's documents and downloads, no other folder. */
export const FOLDERS = ["~/Documents/**", "~/Downloads/**", "~/Desktop/**"] as const;
const READS = /\.(xlsx|docx|pdf|csv|tsv|md|txt)$/iu;
const PLAIN = /\.(csv|tsv|md|txt)$/iu;
/** Files read for one draft, and how much of each. */
const MOST = 4;
const CHARS = 6000;

export interface Related {
  name: string;
  text: string;
}

export interface RelatedDeps {
  core: Pick<BridgeClient, "call">;
  commands: Pick<Commands, "has" | "run">;
}

/** Words that say little about which file is meant. */
const COMMON = new Set(
  "a an the for of to and with my our your by quote seats 그 이 저 및 용 석 명 개".split(" "),
);

/** The words files are looked for by: what was promised, without its numbers, and whom it is for. */
export function wordsFor(
  promise: CallPromise,
  to: readonly PersonRef[],
  meeting: string | undefined,
): string[] {
  const what = promise.what
    .replace(/\d[\d,.]*\s*(?:석|명|개|부|seats?|people)?/giu, " ")
    .split(/[\s·,()]+/u)
    .filter((word) => word.length > 1 && !COMMON.has(word.toLowerCase()));
  // The company: the part of an address after the @ that is no provider's, or the meeting's name.
  const hosts = to.flatMap(({ email }) => {
    const host = email?.split("@")[1]?.split(".")[0];
    return host && !/^(gmail|naver|outlook|hotmail|icloud|yahoo|daum|kakao)$/iu.test(host)
      ? [host]
      : [];
  });
  const who = hosts.length ? hosts : to.map(nameOf);
  const names = [...new Set([...who, ...(meeting?.split(/\s+/u).slice(0, 1) ?? [])])];
  const thing = what.at(-1) ?? "";
  return [...new Set([...names.map((n) => `${n} ${thing}`.trim()), thing].filter(Boolean))];
}

const pathOf = (value: unknown): string | undefined => {
  const { args, id } = (value ?? {}) as { args?: { path?: unknown }; id?: unknown };
  const path = typeof args?.path === "string" ? args.path : id;
  return typeof path === "string" && /^(~|\/)/u.test(path) ? path : undefined;
};

/** The person's files that fit `queries`, in the order found, each read once. */
export async function relatedTo(deps: RelatedDeps, queries: readonly string[]): Promise<Related[]> {
  const { core, commands } = deps;
  const found = await Promise.all(
    queries.slice(0, 3).flatMap((query) => [
      core
        .call("search.query", { query, limit: 8, scope: { permission: "search:read" } })
        .then(({ hits }) => hits.map(pathOf))
        .catch(() => []),
      core
        .call("search.system", { query, scope: { permission: "search:system" } })
        .then(({ hits }) => hits.map(pathOf))
        .catch(() => []),
    ]),
  );
  const paths = [...new Set(found.flat())].filter((p) => p !== undefined && READS.test(p));
  const texts = await Promise.all(
    paths.slice(0, MOST * 2).map(async (path): Promise<Related | undefined> => {
      const text = await textOf(core, commands, path as string).catch(() => "");
      const name = (path as string).split("/").at(-1) ?? "";
      return text.trim() ? { name, text: text.slice(0, CHARS) } : undefined;
    }),
  );
  return texts.filter((t) => t !== undefined).slice(0, MOST);
}

async function textOf(
  core: Pick<BridgeClient, "call">,
  commands: Pick<Commands, "has" | "run">,
  path: string,
): Promise<string> {
  if (PLAIN.test(path)) {
    const scope = { permission: "fs:read" as const, paths: [path] };
    return (await core.call("fs.read", { path, encoding: "utf8", scope })).content;
  }
  if (!commands.has(TEXT)) return "";
  const answer = (await commands.run(TEXT, { path, chars: CHARS })) as { text?: unknown };
  return typeof answer?.text === "string" ? answer.text : "";
}

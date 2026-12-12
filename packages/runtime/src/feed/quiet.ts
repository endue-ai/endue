/**
 * Quieting a kind of item (ADR 0629): the words that say "don't tell me about these" in the desk's
 * six languages, the kind an item belongs to (its source, or its source and kind where a source
 * has more than one), and the kinds the person quieted, kept in `desk.eris.feed.quiet`. A quieted
 * kind stays on the feed for when she is asked; it is never said first.
 */
import type { Language } from "@endue-ai/bridge";
import type { Settings } from "../settings";
import { type FeedKey, feedText } from "./copy";
import type { FeedItem, FeedSource } from "./types";

export const QUIET = "desk.eris.feed.quiet";

/** Sources whose items come in more than one kind, each quieted on its own. */
const SPLIT: ReadonlySet<FeedSource> = new Set(["system", "pace"]);

/** The quiet keys an item can have; Settings names each. */
export const QUIET_KEYS = [
  "calendar",
  "mail",
  "system:battery",
  "system:disk",
  "usage",
  "traffic",
  "fleet",
  "pace:stretch",
  "pace:night",
  "habits",
] as const;
export type QuietKey = (typeof QUIET_KEYS)[number];

const NAMES: Record<QuietKey, FeedKey> = {
  calendar: "quiet.calendar",
  mail: "quiet.mail",
  "system:battery": "quiet.systemBattery",
  "system:disk": "quiet.systemDisk",
  usage: "quiet.usage",
  traffic: "quiet.traffic",
  fleet: "quiet.fleet",
  "pace:stretch": "quiet.paceStretch",
  "pace:night": "quiet.paceNight",
  habits: "quiet.habits",
};

/** What a quieted kind is called, in her words and in Settings; an unknown one by its key. */
export const quietName = (lang: Language, key: string): string =>
  key in NAMES ? feedText(lang, NAMES[key as QuietKey]) : key;

// Korean and the CJK languages with their spaces taken out; the rest in words.
const SPOKEN = [
  // Korean: "이런 건 / 이런 거 / 이건 / 그런 건" + "말하지 마 / 알려주지 마 / 말 안 해도 돼 / 그만".
  /^(이런|이런건|이런거|이건|이거|그런건|그런거|이런알림|이런얘기|이런말)(은|는)?(말하지마|말하지말아|말하지말아줘|말하지말아요|알려주지마|알려주지말아|알려주지말아줘|말안해도돼|말안해도돼요|안알려줘도돼|그만|그만말해|그만알려줘|됐어)/u,
  // Japanese.
  /^(こういうの|こういうこと|これ|そういうの)(は)?(言わないで|言わなくていい|教えなくていい|知らせなくていい)/u,
  // Chinese.
  /^(这种|这类|这个|这些)(的)?(别告诉我|不用告诉我|不用说|别说了|别再说)/u,
];
const WORDS = [
  /^(please )?(don'?t|do not|stop) (tell|telling) me (about )?(this|these|that|those)( kind of things?)?( anymore)?( please)?$/u,
  /^(please )?(no more|not) (of )?(these|this|that)( please)?$/u,
  /^ne (me )?(dis|parle) plus (de )?(ça|cela|ces choses)$/u,
  /^ne me dis plus (ça|cela)$/u,
  /^(sag|erzähl) mir (so etwas|sowas|das|davon) nicht( mehr)?$/u,
  /^(so etwas|sowas|das) (nicht mehr|bitte nicht mehr) (sagen|erzählen)$/u,
];

/** Whether `line` says "don't tell me about these". */
export function quietOf(line: string): boolean {
  const text = line
    .toLowerCase()
    .replace(/[’`]/gu, "'")
    .replace(/[.,!?~…。！？、，]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  if (!text) return false;
  const joined = text.replace(/\s/gu, "");
  return SPOKEN.some((re) => re.test(joined)) || WORDS.some((re) => re.test(text));
}

/** The kind `item` belongs to, as quieted. */
export function quietKeyOf(item: FeedItem): string {
  return item.kind && SPLIT.has(item.source) ? `${item.source}:${item.kind}` : item.source;
}

type Read = Pick<Settings, "get">;

/** The kinds quieted now. */
export const quietedOf = (settings: Read): string[] => {
  const value = settings.get<unknown>(QUIET);
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
};

/** Whether `item`'s kind is quieted. */
export const quieted = (settings: Read, item: FeedItem): boolean =>
  quietedOf(settings).includes(quietKeyOf(item));

/** Quiet `key` too. */
export function quiet(settings: Pick<Settings, "get" | "set">, key: string): void {
  const now = quietedOf(settings);
  if (!now.includes(key)) settings.set(QUIET, [...now, key]);
}

/** Say `key` first again. */
export function unquiet(settings: Pick<Settings, "get" | "set">, key: string): void {
  settings.set(
    QUIET,
    quietedOf(settings).filter((k) => k !== key),
  );
}

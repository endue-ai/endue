/**
 * What Eris says about how she did (ADR 0665), on the desk and without a brain: "오늘 어땠어?" gets
 * a short summary of today from the tally, at most three sentences; a line that says she missed a
 * call counts it (`wake.missed`) and she says she noted it. Any other line goes on as before.
 */
import type { Language } from "@endue-ai/bridge";
import { metricsText } from "./copy";
import { countingOn, countMetric, loadMetrics, type MetricsCtx } from "./count";
import { lastDays, type Tally } from "./tally";

// Whole lines, as they are said (case, spaces and punctuation taken out).
const TODAY = [
  "오늘어땠어",
  "오늘어땠어요",
  "오늘어땠니",
  "오늘어땠나요",
  "오늘어땠는지말해줘",
  "오늘잘했어",
  "howdidyoudotoday",
  "howwastoday",
  "howdidtodaygo",
  "howdidyoudo",
  "今日はどうだった",
  "今日どうだった",
  "今日はどうでした",
  "今天怎么样",
  "今天表现怎么样",
  "你今天怎么样",
  "commentças'estpasséaujourd'hui",
  "commentças'estpasséeaujourd'hui",
  "commentétaitaujourd'hui",
  "wiewarheute",
  "wieliefesheute",
  "wiewardeintag",
];
// How a line that says she missed a call starts.
const MISSED = [
  "아까불렀는데",
  "불렀는데못들었",
  "불렀는데대답",
  "내가불렀잖아",
  "왜불러도",
  "icalledyou",
  "youmissedme",
  "didn'tyouhearme",
  "youdidn'thearme",
  "呼んだのに",
  "さっき呼んだ",
  "我刚才叫你",
  "我叫你了",
  "我叫你你没",
  "jet'aiappelée",
  "jet'aiappelé",
  "tunem'aspasentendu",
  "ichhabedichgerufen",
  "duhastmichnichtgehört",
];

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[.!?,。！？，、「」"“”«»]/g, "")
    .replace(/\s+/g, "");
const TODAYS = new Set(TODAY.map(plain));

export type AboutHerself = "today" | "missed";

/** What a line asks about how she did, or null. */
export function aboutHerself(text: string): AboutHerself | null {
  const line = plain(text);
  if (!line) return null;
  if (TODAYS.has(line)) return "today";
  if (MISSED.some((start) => line.startsWith(start))) return "missed";
  return null;
}

const seconds = (lang: Language, ms: number) =>
  new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(ms / 1000);

/** Today's summary from the tally, at most three sentences. */
export function todaySummary(tally: Tally, now: number, lang: Language, on = true): string {
  if (!on) return metricsText(lang, "today.off");
  const today = lastDays(now, 1);
  const sum = (...names: Parameters<Tally["sum"]>[0]) => tally.sum(names, today);
  const said: string[] = [];
  const requests = sum("request.done", "request.failed", "request.stopped");
  if (requests > 0)
    said.push(metricsText(lang, "today.requests", { count: requests, done: sum("request.done") }));
  const first = tally.percentile("first-sound", today, 50);
  if (first !== undefined)
    said.push(metricsText(lang, "today.firstSound", { seconds: seconds(lang, first) }));
  const missed = sum("wake.missed");
  const falseWakes = sum("wake.false");
  if (missed > 0) said.push(metricsText(lang, "today.missed", { count: missed }));
  else if (falseWakes > 0) said.push(metricsText(lang, "today.falseWakes", { count: falseWakes }));
  const items = sum("feed.said");
  if (items > 0 && said.length < 3)
    said.push(metricsText(lang, "today.items", { count: items, taken: sum("feed.taken") }));
  return said.length ? said.slice(0, 3).join(" ") : metricsText(lang, "today.nothing");
}

/**
 * The answer to a line about how she did, typed or spoken; undefined for any other line. A missed
 * call is counted at once.
 */
export function answerAboutHerself(
  ctx: MetricsCtx & { store: { get(): { lang: Language } } },
  line: string,
): Promise<string> | undefined {
  const about = aboutHerself(line);
  if (!about) return undefined;
  const lang: Language = ctx.store.get().lang;
  if (about === "missed") {
    countMetric(ctx, "wake.missed");
    return Promise.resolve(metricsText(lang, "noted"));
  }
  const on = countingOn(ctx.runtime.settings);
  return loadMetrics(ctx).then(
    (tally) => todaySummary(tally, ctx.wall(), lang, on),
    () => metricsText(lang, "today.nothing"),
  );
}

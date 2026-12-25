/**
 * Eris tells what matters before she is asked (ADR 0625). The feed gathers items from its sources
 * (`sources.ts`); when one is due she says the most important in one line, with how many more wait
 * and at most one next step as a question, and the person answers in words (`eris/offer.ts`): yes
 * takes the step, no keeps the item quiet until it ends, later brings it back in 15 minutes.
 *
 * Tact over coverage (`moment.ts`): the profile's manner decides what she may speak of first, and
 * she waits for a moment that allows it: not while she listens or thinks, the person writes to her,
 * the screen is locked or do-not-disturb holds the item's level. What waited is said at the next
 * such moment, in one line. After a line she leaves a gap before the next. Past the day's limit a
 * line shows on her card without her voice. `desk.feed.list` answers the feed to an agent, so she
 * can say what she has when asked. Other modules hand her items through `feedEntry` (ADR 0628) and
 * hear when one was told or turned down; habit suggestions come that way.
 *
 * The room (ADR 0629, `room.ts`): the attention state holds her in a meeting, a presentation or a
 * shared screen and while the person speaks or types; on speakers she says an item's `aloud` line
 * and shows the content, in full only into headphones or as Settings allows. "이런 건 말하지 마"
 * right after an item quiets its kind (`quiet.ts`). What came of each item is counted (`counts.ts`).
 * While the person is away (ADR 0631) everything waits, and each line is offered once to an open
 * phone page (ADR 0646): one the page took is told. Back with more than one line held, she says how
 * many in one line ("그동안 두 가지가 있었어요.") and shows their list on her HUD.
 */
import type { BridgeClient, Language } from "@endue-ai/bridge";
import { attentionText, thingsText } from "../attention/copy";
import { herVoice } from "../eris/her-voice";
import { mannerOf } from "../eris/manner";
import { voiceIf } from "../eris/mouth";
import { OFFER_MS, offersFor } from "../eris/offer";
import { countMetric } from "../metrics/count";
import type { CountName } from "../metrics/names";
import { phoneOf } from "../phone/tell";
import type { ShellCtx } from "../shell/context";
import { onceClear } from "./clear";
import { feedText } from "./copy";
import { COUNTS_KEY, type CountKind, Counts } from "./counts";
import { type ItemHooks, openFeedEntry } from "./entry";
import { Feed } from "./feed";
import { watchHabits } from "./habit-source";
import { feedInlet } from "./inlet";
import { momentFor } from "./moment";
import { watchPace } from "./pace-source";
import { QUIET, quiet, quieted, quietKeyOf, quietName, quietOf } from "./quiet";
import { awayNow, contentAloud, roomKey, signalsOf, watchRoom } from "./room";
import {
  dailyLimit,
  FEED_KEY,
  meetingLead,
  paceNight,
  paceStretch,
  sourceOn,
  vipOf,
} from "./settings";
import { watchSources } from "./sources";
import type { FeedItem, FeedSource, FeedStep } from "./types";

/** The quiet she leaves after a line before the next. */
export const GAP_MS = 90_000;
/** How long a "later" waits. */
export const LATER_MS = 15 * 60_000;
/** How often she looks again at what waits, for snoozes and gaps that ran out. */
const TICK_MS = 30_000;
/** How long after a change the feed is written to the shell storage. */
const SAVE_MS = 1000;
/** What came of an item, as the quality counters name it (ADR 0666). */
const METRIC_OF = {
  said: "feed.said",
  shown: "feed.said",
  taken: "feed.taken",
  dismissed: "feed.dismissed",
  quieted: "feed.quieted",
} as const satisfies Record<CountKind, CountName>;

export interface FeedOptions {
  /** Say a line aloud (her voice on this desk by default, ADR 0773); called only while it is on. */
  speak?: Parameters<typeof voiceIf>[1];
  /** Run `run` now and every `ms`; answers what stops it. Timers by default. */
  every?: (ms: number, run: () => void) => () => void;
  /** Where the desk's input is heard, for the pace, and where its overlays show. */
  doc?: Document;
  /** How long no overlay may have shown before the calendar and the mail ask (`SETTLE_MS`). */
  settle?: number;
}

type Ctx = Pick<
  ShellCtx,
  "store" | "eris" | "wall" | "bridge" | "runtime" | "attention" | "brief" | "started"
>;

const timers = (ms: number, run: () => void) => {
  run();
  const id = setInterval(run, ms);
  return () => clearInterval(id);
};

export function mountFeed(
  ctx: Ctx,
  core: Pick<BridgeClient, "call">,
  options: FeedOptions = {},
): () => void {
  const { store } = ctx;
  const settings = ctx.runtime.settings;
  const every = options.every ?? timers;
  const doc = options.doc ?? (typeof document === "undefined" ? undefined : document);
  const lang = (): Language => store.get().lang;
  const aloud = voiceIf(() => mannerOf(store.get()).voice, options.speak ?? herVoice(ctx));
  let feed: Feed | undefined;
  let locked = false;
  let quietUntil = 0;
  let mounted = true;
  /** Lines waited while the person was away, to be caught up in one line. */
  let heldAway = false;
  /** The lines offered to the phone pages during this time away, by key: each once. */
  const phoned = new Set<string>();
  /** What the sources that asked hear of their items, by key. */
  const hooks = new Map<string, ItemHooks>();
  let counts = new Counts();
  let savingCounts: ReturnType<typeof setTimeout> | undefined;
  const saveCounts = () => void ctx.bridge.storage.set(COUNTS_KEY, counts.toJSON()).catch(() => {});
  const count = (item: FeedItem, kind: CountKind) => {
    counts.add(item.source, kind, ctx.wall());
    // The quality page counts the same, across sources (ADR 0666).
    countMetric(ctx, METRIC_OF[kind]);
    clearTimeout(savingCounts);
    savingCounts = setTimeout(saveCounts, SAVE_MS);
  };

  const run = async (step: FeedStep) => {
    if (step.open) {
      const scope = { permission: "shell:open" as const, schemes: ["https" as const] };
      await core.call("shell.open", { target: step.open, scope });
    } else if (step.command) await ctx.runtime.commands.run(step.command, step.args);
    else if (step.notice) await ctx.runtime.notices.activate(step.notice, false);
  };

  /** Its kind quieted, at the person's word right after it: what she says back. */
  const quietIt = (item: FeedItem): string => {
    const key = quietKeyOf(item);
    quiet(settings, key);
    count(item, "quieted");
    offersFor(store).drop(item.key);
    return feedText(lang(), "quiet.done", { what: quietName(lang(), key) });
  };

  const tell = (item: FeedItem, more: number, aloudToo: boolean) => {
    const now = ctx.wall();
    const words = (first: string) => {
      const parts = [first];
      if (more > 0) parts.push(feedText(lang(), "more", { count: more }));
      if (item.step) parts.push(item.step.ask);
      return parts.join(" ");
    };
    const line = words(item.line);
    ctx.eris.say(line);
    ctx.attention?.spoke(line, now);
    const spoken = aloudToo && mannerOf(store.get()).voice;
    if (aloudToo) {
      aloud(contentAloud(ctx) ? line : words(item.aloud ?? item.line), lang());
      feed?.spoke(now);
    }
    count(item, spoken ? "said" : "shown");
    feed?.told(item);
    hooks.get(item.key)?.told?.(item);
    quietUntil = now + GAP_MS;
    const offers = offersFor(store);
    if (!item.step) offers.drop();
    else {
      const step = item.step;
      offers.ask({
        id: item.key,
        until: now + OFFER_MS,
        yes: () => {
          count(item, "taken");
          return run(step);
        },
        no: () => {
          count(item, "dismissed");
          hooks.get(item.key)?.no?.(item);
          feed?.dismiss(item.key, ctx.wall());
        },
        later: () => feed?.snooze(item.key, ctx.wall(), LATER_MS),
      });
    }
    offers.follow({
      until: now + OFFER_MS,
      take: (heard) => (quietOf(heard) ? quietIt(item) : undefined),
    });
  };

  /** Back from away: how many came up, in one line, and their list on her HUD (ADR 0631). */
  const catchUp = (items: FeedItem[], voiced: boolean) => {
    const now = ctx.wall();
    const words = lang();
    const line = attentionText(words, "back", { things: thingsText(words, items.length) });
    const list = attentionText(words, "back.list", { list: items.map((i) => i.line).join(" ") });
    ctx.eris.say(line);
    ctx.attention?.spoke(line, now);
    if (ctx.brief) ctx.brief(list);
    else ctx.eris.say(list);
    const spoken = voiced && mannerOf(store.get()).voice;
    if (voiced) {
      aloud(line, words);
      feed?.spoke(now);
    }
    for (const item of items) {
      count(item, spoken ? "said" : "shown");
      feed?.told(item);
      hooks.get(item.key)?.told?.(item);
    }
    quietUntil = now + GAP_MS;
    offersFor(store).drop();
  };

  /** While away, each held line not offered yet goes to the open phone pages; one taken is told. */
  const toPhone = (items: FeedItem[]) => {
    const phone = ctx.attention ? phoneOf(ctx.attention) : undefined;
    if (!phone) return;
    for (const item of items) {
      if (phoned.has(item.key)) continue;
      phoned.add(item.key);
      void phone.tell(item.line, "feed").then(
        (took) => {
          if (!took || !feed || !awayNow(ctx)) return;
          if (!feed.due(ctx.wall()).some((due) => due.key === item.key)) return;
          count(item, "shown");
          feed.told(item);
          hooks.get(item.key)?.told?.(item);
        },
        () => {},
      );
    }
  };

  /** Say what is due, if now is the moment for it. */
  const consider = () => {
    if (!feed || !mounted) return;
    const now = ctx.wall();
    feed.prune(now);
    const live = new Set(feed.list(now).map((item) => item.key));
    for (const key of hooks.keys()) if (!live.has(key)) hooks.delete(key);
    const manner = mannerOf(store.get());
    const moment = signalsOf(ctx, locked);
    const due = feed
      .due(now)
      .filter((item) => sourceOn(settings, item.source) && !quieted(settings, item));
    // What she may not speak of first stays on the feed, for when she is asked.
    const sayable = due.filter((item) => {
      if (momentFor(item.importance, manner, moment) !== "quiet") return true;
      feed?.told(item);
      return false;
    });
    const top = sayable[0];
    const away = awayNow(ctx);
    if (!away) phoned.clear();
    if (!top) {
      if (!away) heldAway = false;
      return;
    }
    if (away) {
      heldAway = true;
      toPhone(sayable);
      return;
    }
    if (now < quietUntil && top.importance !== "urgent") return;
    const when = momentFor(top.importance, manner, moment);
    if (when === "hold" || when === "quiet") return;
    const voiced = when === "say" && feed.maySpeak(now, dailyLimit(settings));
    if (heldAway) {
      heldAway = false;
      if (sayable.length > 1) return catchUp(sayable, voiced);
    }
    tell(top, sayable.length - 1, voiced);
  };

  const take = (item: FeedItem, heard?: ItemHooks) => {
    if (!feed || !sourceOn(settings, item.source)) return;
    if (heard) hooks.set(item.key, heard);
    if (feed.add(item) !== "quiet") consider();
  };

  let saving: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    clearTimeout(saving);
    saving = setTimeout(() => {
      if (feed) void ctx.bridge.storage.set(FEED_KEY, feed.toJSON()).catch(() => {});
    }, SAVE_MS);
  };

  const offs: (() => void)[] = [
    ctx.runtime.commands.define("desk.feed.list", {
      title: () => feedText(lang(), "command.list"),
      keywords: ["feed", "missed", "news", "알림", "놓친", "챙길"],
      owner: "desk",
      run: () => ({ items: (feed?.list(ctx.wall()) ?? []).map(({ step: _s, ...item }) => item) }),
      agent: {
        description:
          "What may matter to the person now, as Eris's feed holds it on this computer: upcoming meetings, important mail, a low battery or a full disk, and what Usage and Traffic told. Each item has its source, importance (urgent, high or normal), one line in the person's language and when it came. Read it when the person asks what they missed or what is coming.",
        readOnly: true,
      },
    }),
    ctx.runtime.commands.define("desk.feed.counts", {
      title: () => feedText(lang(), "command.counts"),
      owner: "desk",
      run: (args) => {
        const day = (args as { day?: unknown } | undefined)?.day;
        return { counts: typeof day === "string" ? counts.day(day) : counts.toJSON().days };
      },
      agent: {
        description:
          "What came of what Eris said first, counted on this computer per local day (YYYY-MM-DD) and source: said aloud, shown without her voice, taken, dismissed and quieted. Give day for one day; without it, the last 90 days.",
        args: { type: "object", properties: { day: { type: "string" } } },
        readOnly: true,
      },
    }),
    store.watch((s) => s.eris.state, consider),
    store.watch((s) => s.composer, consider),
    settings.onChange((keys) => {
      if (keys.some((k) => roomKey(k) || k.startsWith("desk.eris.feed.") || k === QUIET))
        consider();
    }),
    // The room changes: a meeting ends, the screen is no longer shared (ADR 0630).
    watchRoom(ctx, consider),
    ctx.bridge.screen?.locked((now) => {
      locked = now;
      consider();
    }) ?? (() => {}),
  ];

  const read = (key: string) => ctx.bridge.storage.get<unknown>(key).catch(() => undefined);
  void Promise.all([read(FEED_KEY), read(COUNTS_KEY)]).then(([kept, keptCounts]) => {
    if (!mounted) return;
    counts = new Counts(keptCounts);
    counts.prune(ctx.wall());
    feed = new Feed(kept);
    offs.push(feed.onChange(save));
    offs.push(
      watchSources(ctx, core, {
        on: (source: FeedSource) => sourceOn(settings, source),
        lead: () => meetingLead(settings),
        vip: () => vipOf(settings),
        take,
        drop: (key) => feed?.remove(key),
        onceClear: (ask) =>
          onceClear(
            { started: ctx.started, doc, settle: options.settle, now: ctx.wall, every },
            ask,
          ),
        every,
      }),
    );
    // The person's pace, while its switch is on (ADR 0627).
    offs.push(
      watchPace(
        ctx,
        {
          on: () => sourceOn(settings, "pace"),
          stretch: () => paceStretch(settings),
          night: () => paceNight(settings),
          take,
          every,
        },
        doc,
      ),
    );
    // Habits she noticed, offered once as routines (ADR 0628).
    offs.push(watchHabits(ctx, core, { on: () => sourceOn(settings, "habits"), take, every }).stop);
    offs.push(openFeedEntry(store, { take, drop: (key) => feed?.remove(key) }));
    // Her promises, told elsewhere (ADR 0650): kept as told, for when she is asked.
    offs.push(
      feedInlet(store).open((item) => {
        if (feed?.add(item) !== "quiet") feed?.told(item);
      }),
    );
    offs.push(every(TICK_MS, consider));
  });

  return () => {
    mounted = false;
    clearTimeout(saving);
    clearTimeout(savingCounts);
    if (feed) void ctx.bridge.storage.set(FEED_KEY, feed.toJSON()).catch(() => {});
    saveCounts();
    for (const off of offs) off();
  };
}

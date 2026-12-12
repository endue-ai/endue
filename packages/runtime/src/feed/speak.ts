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
 */
import type { BridgeClient, Language, NotifyLevel } from "@endue-ai/bridge";
import { replyVoice } from "../eris/local-voice";
import { mannerOf } from "../eris/manner";
import { voiceIf } from "../eris/mouth";
import { OFFER_MS, offersFor } from "../eris/offer";
import { countMetric } from "../metrics/count";
import type { ShellCtx } from "../shell/context";
import { feedText } from "./copy";
import { type ItemHooks, openFeedEntry } from "./entry";
import { Feed } from "./feed";
import { watchHabits } from "./habit-source";
import { momentFor, type Signals } from "./moment";
import { watchPace } from "./pace-source";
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

const DND = "desk.notify.dnd";
const DND_ALLOWS = "desk.notify.dnd-allows";
/** The quiet she leaves after a line before the next. */
export const GAP_MS = 90_000;
/** How long a "later" waits. */
export const LATER_MS = 15 * 60_000;
/** How often she looks again at what waits, for snoozes and gaps that ran out. */
const TICK_MS = 30_000;
/** How long after a change the feed is written to the shell storage. */
const SAVE_MS = 1000;

export interface FeedOptions {
  /** Say a line aloud (the desk's voice by default); called only while her voice is on. */
  speak?: Parameters<typeof voiceIf>[1];
  /** Run `run` now and every `ms`; answers what stops it. Timers by default. */
  every?: (ms: number, run: () => void) => () => void;
  /** Where the desk's input is heard, for the pace. */
  doc?: Document;
}

type Ctx = Pick<ShellCtx, "store" | "eris" | "wall" | "bridge" | "runtime">;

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
  const lang = (): Language => store.get().lang;
  const aloud = voiceIf(
    () => mannerOf(store.get()).voice,
    options.speak ?? replyVoice(ctx.bridge.voice),
  );
  let feed: Feed | undefined;
  let locked = false;
  let quietUntil = 0;
  let mounted = true;
  /** What the sources that asked hear of their items, by key. */
  const hooks = new Map<string, ItemHooks>();

  const signals = (): Signals => ({
    dnd: {
      on: settings.get<boolean>(DND, false) === true,
      allows: settings.get<NotifyLevel[]>(DND_ALLOWS, ["error"]) ?? [],
    },
    locked,
    busy: ["listening", "thinking"].includes(store.get().eris.state),
    writing: store.get().composer.open && store.get().composer.text.trim() !== "",
  });

  const run = async (step: FeedStep) => {
    if (step.open) {
      const scope = { permission: "shell:open" as const, schemes: ["https" as const] };
      await core.call("shell.open", { target: step.open, scope });
    } else if (step.command) await ctx.runtime.commands.run(step.command, step.args);
    else if (step.notice) await ctx.runtime.notices.activate(step.notice, false);
  };

  const tell = (item: FeedItem, more: number, aloudToo: boolean) => {
    const now = ctx.wall();
    const parts = [item.line];
    if (more > 0) parts.push(feedText(lang(), "more", { count: more }));
    if (item.step) parts.push(item.step.ask);
    const line = parts.join(" ");
    ctx.eris.say(line);
    if (aloudToo) {
      aloud(line, lang());
      feed?.spoke(now);
    }
    feed?.told(item);
    hooks.get(item.key)?.told?.(item);
    // What she brings up, and the yes and no it gets, are counted (ADR 0665).
    countMetric(ctx, "feed.said");
    quietUntil = now + GAP_MS;
    const offers = offersFor(store);
    if (!item.step) return offers.drop();
    const step = item.step;
    offers.ask({
      id: item.key,
      until: now + OFFER_MS,
      yes: () => {
        countMetric(ctx, "feed.taken");
        return run(step);
      },
      no: () => {
        countMetric(ctx, "feed.dismissed");
        hooks.get(item.key)?.no?.(item);
        feed?.dismiss(item.key, ctx.wall());
      },
      later: () => feed?.snooze(item.key, ctx.wall(), LATER_MS),
    });
  };

  /** Say what is due, if now is the moment for it. */
  const consider = () => {
    if (!feed || !mounted) return;
    const now = ctx.wall();
    feed.prune(now);
    const live = new Set(feed.list(now).map((item) => item.key));
    for (const key of hooks.keys()) if (!live.has(key)) hooks.delete(key);
    const manner = mannerOf(store.get());
    const moment = signals();
    const due = feed.due(now).filter((item) => sourceOn(settings, item.source));
    // What she may not speak of first stays on the feed, for when she is asked.
    const sayable = due.filter((item) => {
      if (momentFor(item.importance, manner, moment) !== "quiet") return true;
      feed?.told(item);
      return false;
    });
    const top = sayable[0];
    if (!top) return;
    if (now < quietUntil && top.importance !== "urgent") return;
    const when = momentFor(top.importance, manner, moment);
    if (when === "hold" || when === "quiet") return;
    const voiced = when === "say" && feed.maySpeak(now, dailyLimit(settings));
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
          "What may matter to the person now, as Eris's feed holds it on this computer: upcoming meetings, important mail, a low battery or a full disk, and what Usage, Traffic and Fleet told. Each item has its source, importance (urgent, high or normal), one line in the person's language and when it came. Read it when the person asks what they missed or what is coming.",
        readOnly: true,
      },
    }),
    store.watch((s) => s.eris.state, consider),
    store.watch((s) => s.composer, consider),
    settings.onChange((keys) => {
      if (keys.some((k) => k === DND || k.startsWith("desk.eris.feed.") || k === DND_ALLOWS))
        consider();
    }),
    ctx.bridge.screen?.locked((now) => {
      locked = now;
      consider();
    }) ?? (() => {}),
  ];

  void ctx.bridge.storage
    .get<unknown>(FEED_KEY)
    .catch(() => undefined)
    .then((kept) => {
      if (!mounted) return;
      feed = new Feed(kept);
      offs.push(feed.onChange(save));
      offs.push(
        watchSources(ctx, core, {
          on: (source: FeedSource) => sourceOn(settings, source),
          lead: () => meetingLead(settings),
          vip: () => vipOf(settings),
          take,
          drop: (key) => feed?.remove(key),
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
          options.doc ?? (typeof document === "undefined" ? undefined : document),
        ),
      );
      // Habits she noticed, offered once as routines (ADR 0628).
      offs.push(
        watchHabits(ctx, core, { on: () => sourceOn(settings, "habits"), take, every }).stop,
      );
      offs.push(openFeedEntry(store, { take, drop: (key) => feed?.remove(key) }));
      offs.push(every(TICK_MS, consider));
    });

  return () => {
    mounted = false;
    clearTimeout(saving);
    if (feed) void ctx.bridge.storage.set(FEED_KEY, feed.toJSON()).catch(() => {});
    for (const off of offs) off();
  };
}

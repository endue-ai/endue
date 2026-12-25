/**
 * Eris opens the day and closes it (ADR 0626). At the first moment the desk shows after the
 * morning time she gives the morning briefing, opening with the profile's greeting; after the
 * evening time, the wrap-up; each once a day, with its card (`card.ts`), and the first only once
 * the desk's start is over and nothing covers it (`feed/clear.ts`). Tact as for her feed
 * (`feed/moment.ts`, `feed/room.ts`): not while do-not-disturb holds a warning, the screen is
 * locked, she listens or thinks, the person writes to her, or the room says a meeting, a shared
 * screen, a presentation, speech, typing or focus (ADR 0630); then at the next moment that allows
 * it. Spoken aloud only while the profile's voice is on, and on speakers as the quiet speech, with
 * no event title or sender in it (ADR 0629); the card and the talk line keep them. Due while the
 * person is away (ADR 0631), it is offered once to an open phone page (ADR 0646); taken, it counts
 * as given and its card shows. Everything is assembled on the computer (`gather.ts`); only the
 * weather and its place ask the network, and only with the person's grant. `desk.briefing.show` gives it when asked,
 * as an answer for her to say, within a few seconds: a question to the person or the weather still
 * unanswered by then is left out and named, never waited on (#1643); `desk.briefing.find-place`
 * finds the weather's place for Settings. With none set she finds it herself (`here.ts`), and
 * `desk.place.here` and `desk.weather` answer her questions about it.
 */
import type { BridgeClient, Language, NetFetchParams } from "@endue-ai/bridge";
import { herVoice } from "../eris/her-voice";
import { dayOf, mannerOf } from "../eris/manner";
import { voiceIf } from "../eris/mouth";
import { GREETED_KEY } from "../eris/speak-up";
import { onceClear } from "../feed/clear";
import { momentFor } from "../feed/moment";
import { readsOf } from "../feed/reads";
import { awayNow, contentAloud, roomKey, signalsOf, watchRoom } from "../feed/room";
import { phoneOf } from "../phone/tell";
import type { ShellCtx } from "../shell/context";
import { assemble, tellsNothing } from "./assemble";
import { mountCard } from "./card";
import { briefingText } from "./copy";
import { forecastsOf } from "./forecasts";
import { gather } from "./gather";
import { GEO_HOST, hereFinder } from "./here";
import { defineHereCommand } from "./here-commands";
import { BRIEFING_KEY, kindOn, partKey, partOn, placeAuto, placeOf, timeOf } from "./settings";
import type { Briefing, BriefingKind, Part, Weather } from "./types";
import { findPlace, type Kept, MET_HOST, PLACE_HOST, readForecast } from "./weather";
import { defineWeatherCommands } from "./weather-commands";
import { dueKind, type Given, type Times } from "./when";

/** How often she looks whether a briefing came due while the desk shows. */
const TICK_MS = 30_000;
/** How long a briefing asked for waits on a question to the person or the weather. */
export const ASKED_WAIT_MS = 4_000;
/** How long one given at its time waits on them. */
export const DUE_WAIT_MS = 60_000;

export interface BriefingOptions {
  /** Where the card goes; none, no card. */
  root?: HTMLElement;
  doc?: Document;
  /** Say a line aloud (her voice on this desk by default, ADR 0773); called only while it is on. */
  speak?: Parameters<typeof voiceIf>[1];
  /** Run `run` every `ms`; answers what stops it. Timers by default. */
  every?: (ms: number, run: () => void) => () => void;
  /** How long a briefing asked for, and one at its time, waits on a question or the weather. */
  waits?: { asked: number; due: number };
  /** How long no overlay may have shown before the first one at the start (`SETTLE_MS`). */
  settle?: number;
}

type Ctx = Pick<
  ShellCtx,
  "store" | "eris" | "wall" | "bridge" | "runtime" | "attention" | "started"
>;
type Stored = Given & { forecast?: Kept };

const timers = (ms: number, run: () => void) => {
  const id = setInterval(run, ms);
  return () => clearInterval(id);
};

const keptOf = (value: unknown): Stored =>
  value && typeof value === "object" ? (value as Stored) : {};

export function mountBriefing(
  ctx: Ctx,
  core: Pick<BridgeClient, "call">,
  options: BriefingOptions = {},
): { due(): boolean; dispose(): void } {
  const { store } = ctx;
  const settings = ctx.runtime.settings;
  const doc = options.doc ?? (typeof document === "undefined" ? undefined : document);
  const lang = (): Language => store.get().lang;
  const aloud = voiceIf(() => mannerOf(store.get()).voice, options.speak ?? herVoice(ctx));
  const card = options.root ? mountCard(options.root, doc) : undefined;
  let kept: Stored = {};
  let loaded = false;
  /** The desk's start is over and the desk was clear: before that nothing is given or asked. */
  let open = false;
  let giving = false;
  let locked = false;
  let mounted = true;
  let waiting: Briefing | undefined;

  const times = (): Times => ({
    ...(kindOn(settings, "morning") ? { morning: timeOf(settings, "morning") } : {}),
    ...(kindOn(settings, "evening") ? { evening: timeOf(settings, "evening") } : {}),
  });
  const busy = () => ["listening", "thinking"].includes(store.get().eris.state);
  const moment = () => momentFor("high", mannerOf(store.get()), signalsOf(ctx, locked));
  const save = () => void ctx.bridge.storage.set(BRIEFING_KEY, kept).catch(() => {});

  // The network, for the weather and its place alone: asked once per run of the desk, for those hosts.
  // A no turns the weather off, and turning it on asks once more, as for what she reads (`allowedFor`).
  let net: Promise<boolean> | undefined;
  let netRefused = false;
  let netAgain = false;
  const netAllowed = () => {
    net ??= core
      .call("perm.request", {
        permission: { permission: "net:fetch", hosts: [MET_HOST, PLACE_HOST, GEO_HOST] },
        reason: briefingText(lang(), "ask.net"),
        duration: "always",
        ...(netAgain ? { again: true } : {}),
      })
      .then(
        ({ granted }) => {
          netRefused = !granted;
          if (netRefused && partOn(settings, "weather")) settings.set(partKey("weather"), false);
          return granted;
        },
        () => false,
      );
    return net;
  };
  const fetch = (params: NetFetchParams) => core.call("net.fetch", params);
  const here = hereFinder({
    set: () => placeOf(settings),
    auto: () => placeAuto(settings),
    net: netAllowed,
    fetch,
    lang,
    timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    now: () => ctx.wall(),
  });
  const forecast = forecastsOf({
    fetch,
    net: netAllowed,
    now: () => ctx.wall(),
    here: {
      get: () => kept.forecast,
      set: (forecast) => {
        kept = { ...kept, forecast };
        save();
      },
    },
  });
  const weather = async (from: number, to: number): Promise<Weather | undefined> => {
    const place = await here();
    if (!place) return "unset";
    if (!(await netAllowed())) return undefined;
    const read = readForecast(await forecast(place, true), from, to);
    return read ? { place: place.name, ...read } : "offline";
  };

  const waits = options.waits ?? { asked: ASKED_WAIT_MS, due: DUE_WAIT_MS };
  const make = async (kind: BriefingKind, greeting: string, wait = waits.due) => {
    const now = ctx.wall();
    const facts = await gather(ctx, core, kind, { now, given: kept, greeting, weather, wait });
    const on = (part: Part) => partOn(settings, part);
    const briefing: Briefing = assemble(facts, on);
    return { briefing, late: facts.late ?? [], nothing: tellsNothing(facts, on) };
  };

  const say = (briefing: Briefing) => {
    if (busy()) {
      waiting = briefing;
      return;
    }
    ctx.eris.say(briefing.speech);
    ctx.attention?.spoke(briefing.speech, ctx.wall());
    aloud(contentAloud(ctx) ? briefing.speech : briefing.quiet, lang());
  };

  const give = async (kind: BriefingKind) => {
    giving = true;
    try {
      const now = ctx.wall();
      const day = dayOf(now);
      const was = kept;
      kept = { ...kept, [kind]: day, ...(kind === "evening" ? { eveningAt: now } : {}) };
      save();
      let greeting = "";
      let before: string | undefined;
      const manner = mannerOf(store.get());
      if (kind === "morning" && manner.greeting.trim() !== "") {
        const last = await ctx.bridge.storage.get<string>(GREETED_KEY).catch(() => undefined);
        if (last !== day) {
          greeting = manner.greeting;
          before = last ?? "";
          await ctx.bridge.storage.set(GREETED_KEY, day).catch(() => {});
        }
      }
      const { briefing, nothing, late } = await make(kind, greeting);
      if (!mounted) return;
      if (nothing) {
        // Nothing to tell: no card and no word, today. Her greeting stays for what she says first.
        if (before !== undefined) await ctx.bridge.storage.set(GREETED_KEY, before).catch(() => {});
        // A question still open may bring something to tell: the briefing stays due until it is
        // answered, and is given then.
        if (late.length > 0) {
          // What the weather kept meanwhile stays; what was given is as it was before.
          kept = { ...was, ...(kept.forecast ? { forecast: kept.forecast } : {}) };
          save();
        }
        return;
      }
      card?.show(briefing);
      say(briefing);
    } finally {
      giving = false;
    }
  };

  /** The briefings offered to the phone pages while away, by kind and day: each once. */
  const phoned = new Set<string>();
  const toPhone = async (kind: BriefingKind) => {
    const now = ctx.wall();
    const phone = ctx.attention ? phoneOf(ctx.attention) : undefined;
    const once = `${kind}:${dayOf(now)}`;
    if (!phone || phoned.has(once)) return;
    phoned.add(once);
    giving = true;
    try {
      const { briefing, nothing } = await make(kind, "");
      if (!mounted || nothing || !(await phone.tell(briefing.speech, "briefing"))) return;
      kept = { ...kept, [kind]: dayOf(now), ...(kind === "evening" ? { eveningAt: now } : {}) };
      save();
      card?.show(briefing);
    } finally {
      giving = false;
    }
  };

  const consider = () => {
    if (!loaded || !open || giving || !mounted || doc?.visibilityState === "hidden") return;
    const kind = dueKind(times(), kept, ctx.wall());
    if (kind && awayNow(ctx)) void toPhone(kind).catch(() => {});
    if (!kind || moment() !== "say") return;
    void give(kind).catch(() => {});
  };

  const show = async (args: unknown) => {
    const asked = (args as { kind?: unknown } | undefined)?.kind;
    const now = ctx.wall();
    const minutes = new Date(now).getHours() * 60 + new Date(now).getMinutes();
    const kind: BriefingKind =
      asked === "morning" || asked === "evening"
        ? asked
        : minutes >= timeOf(settings, "evening")
          ? "evening"
          : "morning";
    const { briefing, late } = await make(kind, "", waits.asked);
    card?.show(briefing);
    const { title, sentences, speech, rows } = briefing;
    return { kind, title, sentences, speech, rows, ...(late.length > 0 ? { late } : {}) };
  };

  const placeCalled = async (name: string) =>
    (await netAllowed()) ? findPlace(fetch, name, lang()).catch(() => undefined) : undefined;
  const find = async (args: unknown) => {
    const query = (args as { query?: unknown } | undefined)?.query;
    if (typeof query !== "string" || query.trim() === "") return null;
    return (await placeCalled(query.trim())) ?? null;
  };

  const reads = readsOf(core, lang);
  /** A part turned on after a no: its question may come again, with the next briefing. */
  const askAgain = (keys: string[]) => {
    const on = (part: Part) => keys.includes(partKey(part)) && partOn(settings, part);
    if (on("schedule")) reads.askAgain("event");
    if (on("mail")) reads.askAgain("message");
    if (!on("weather") || !netRefused) return;
    net = undefined;
    netRefused = false;
    netAgain = true;
  };

  const every = options.every ?? timers;
  const visible = () => consider();
  doc?.addEventListener("visibilitychange", visible);
  const offs: (() => void)[] = [
    ctx.runtime.commands.define("desk.briefing.show", {
      title: () => briefingText(lang(), "command.show"),
      keywords: ["briefing", "brief", "wrap-up", "today", "브리핑", "정리", "오늘"],
      owner: "desk",
      run: show,
      agent: {
        description:
          "Eris's briefing, assembled now on this computer, and shown on its card: the morning one (weather, today's schedule, runs that ended overnight, important mail, what waits) or the evening wrap-up (what ended today, how tomorrow starts, what is left, what runs tonight). Answers its sentences in the person's language for you to say, within a few seconds. `late` names parts left out because the person has not yet answered whether you may read the calendar or mail, or the weather did not come in time; say so in a few words. Use it when the person asks for a briefing or how the day went.",
        args: {
          type: "object",
          properties: { kind: { type: "string", enum: ["morning", "evening"] } },
          additionalProperties: false,
        },
        readOnly: true,
      },
    }),
    ctx.runtime.commands.define("desk.briefing.find-place", {
      title: () => briefingText(lang(), "command.find"),
      keywords: ["weather", "place", "날씨", "장소"],
      owner: "desk",
      run: find,
    }),
    defineHereCommand(ctx.runtime.commands, { here, lang }),
    defineWeatherCommands(ctx.runtime.commands, {
      here,
      find: placeCalled,
      forecast,
      now: () => ctx.wall(),
      lang,
    }),
    every(TICK_MS, consider),
    store.watch(
      (s) => s.eris.state,
      () => {
        if (waiting !== undefined && !busy()) {
          const briefing = waiting;
          waiting = undefined;
          say(briefing);
        }
        consider();
      },
    ),
    store.watch((s) => s.composer, consider),
    settings.onChange((keys) => {
      askAgain(keys);
      if (keys.some((k) => roomKey(k) || k.startsWith("desk.eris.briefing."))) consider();
    }),
    watchRoom(ctx, consider),
    // When the desk is about to ask for the calendar or the mail, the weather's hosts are asked
    // for at that moment too: the questions then come on one sheet (ADR 0998), not the weather's
    // alone some seconds after the others were answered.
    reads.asking((kind) => {
      const told = kindOn(settings, "morning") || kindOn(settings, "evening");
      if (!told || !partOn(settings, "weather")) return;
      // Only beside a question the person will see: a kind the desk holds already (chosen in the
      // first run, allowed before) brings none, and the weather then waits for its briefing.
      const permission = { permission: "data:read" as const, kinds: [kind] };
      void core
        .call("perm.query", { permission })
        .then(
          ({ grants }) => grants.length === 0,
          () => true,
        )
        .then((asks) => {
          if (asks && mounted) void netAllowed();
        });
    }),
    ctx.bridge.screen?.locked((now) => {
      locked = now;
      consider();
    }) ?? (() => {}),
    onceClear({ started: ctx.started, doc, settle: options.settle, now: ctx.wall, every }, () => {
      open = true;
      consider();
    }),
  ];

  void ctx.bridge.storage
    .get<unknown>(BRIEFING_KEY)
    .catch(() => undefined)
    .then((value) => {
      kept = keptOf(value);
      loaded = true;
      consider();
    });

  return {
    due: () => dueKind(times(), loaded ? kept : {}, ctx.wall()) === "morning",
    dispose: () => {
      mounted = false;
      doc?.removeEventListener("visibilitychange", visible);
      for (const off of offs) off();
      card?.dispose();
    },
  };
}

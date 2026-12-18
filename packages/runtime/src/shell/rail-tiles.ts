/**
 * What each of the rail's tiles shows (ADR 0710), from what the desk knows now: one value, one word
 * under it, how far its border is drawn (the sound's level, the battery's charge, a timer's time
 * left, the work done), and a tone only when it needs the person: warning for what comes soon,
 * danger for what is on now, the star while Eris listens. The tiles a desk cannot fill are left
 * out: no sound or battery without the system's state, no notifications without the centre; a
 * timer and the work in progress show only while there are any.
 */
import type { A2ATask, LocalAgentRun, SystemState } from "@endue-ai/bridge";
import type { CaptureInForce } from "../bridge/types";
import type { HudTimer } from "../promise/hub";
import type { CopyKey, Lang } from "./copy";
import type { RailId } from "./state";

export type TileId = Exclude<RailId, "arrange">;
export type Tone = "warning" | "danger" | "star";

export interface Tile {
  id: TileId;
  /** The value: a time, a number, a percent; empty when a glyph stands for it. */
  value: string;
  /** A glyph instead of the value: the bell, a muted speaker, Wi-Fi off, the microphone. */
  glyph?: string;
  /** The one word under it. */
  word: string;
  /** What it says in full: the tooltip and the button's name. */
  label: string;
  /** How far its border is drawn, from 0 to 1; none draws no border. */
  amount?: number;
  tone?: Tone;
  /** A switch that is on: listening. */
  on?: boolean;
}

/** An event of the calendar, as the clock reads it. */
export interface NextEvent {
  title: string;
  start: number;
  end: number;
}

/** What the tiles are drawn from, read by `rail-sources.ts` and the store. */
export interface RailFacts {
  /** Wall-clock milliseconds now. */
  now: number;
  /** The next event that has not ended today; null for none, undefined while the calendar is unread. */
  next?: NextEvent | null;
  /** Notices since the centre was last open; undefined on a desk without the centre. */
  unread?: number;
  dnd: boolean;
  /** The computer's state; undefined where the desk cannot read it. */
  system?: SystemState;
  timers: readonly HudTimer[];
  tasks: readonly A2ATask[];
  runs: readonly LocalAgentRun[];
  captures: readonly CaptureInForce[];
  listening: boolean;
  /**
   * With each thing in one place on the edges (ADR 0816), the work tile holds Eris's work too, how
   * many of her tasks wait for the person and how many are at work, and the runs Fleet says need
   * the person; and it shows while nothing runs, as the way to her task panel and Fleet.
   */
  one?: { waiting: number; working: number; fleet: number };
}

type Tr = (key: CopyKey, vars?: Record<string, string | number>) => string;

const MINUTE = 60_000;
/** A meeting this close turns the clock's tile to a warning. */
export const SOON_MS = 10 * MINUTE;

export const timeOf = (lang: Lang, at: number) =>
  new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    at,
  );

/** A timer's time left: 4:05 under an hour, 1h05 past it. */
export function leftOf(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  if (s >= 3600) return `${Math.floor(s / 3600)}h${two(Math.floor((s % 3600) / 60))}`;
  return `${Math.floor(s / 60)}:${two(s % 60)}`;
}

function clock(f: RailFacts, lang: Lang, tr: Tr): Tile {
  const time = timeOf(lang, f.now);
  const next = f.next;
  if (next && next.start <= f.now)
    return {
      id: "clock",
      value: time,
      word: tr("tileNow"),
      label: tr("tileClockNow", { time, title: next.title, end: timeOf(lang, next.end) }),
    };
  if (next) {
    const minutes = Math.ceil((next.start - f.now) / MINUTE);
    const at = timeOf(lang, next.start);
    return {
      id: "clock",
      value: time,
      word: minutes <= 60 ? tr("tileSoon", { n: minutes }) : at,
      label: tr("tileClockNext", { time, title: next.title, at }),
      ...(next.start - f.now <= SOON_MS ? { tone: "warning" as const } : {}),
    };
  }
  const day = new Intl.DateTimeFormat(lang, { weekday: "short" }).format(f.now);
  const date = new Intl.DateTimeFormat(lang, { dateStyle: "full" }).format(f.now);
  return {
    id: "clock",
    value: time,
    word: day,
    label:
      next === null ? tr("tileClockFree", { time, date }) : tr("tileClockDate", { time, date }),
  };
}

function timer(f: RailFacts, tr: Tr): Tile | null {
  const first = [...f.timers].sort((a, b) => a.at - b.at)[0];
  if (!first) return null;
  const left = first.at - f.now;
  return {
    id: "timer",
    value: leftOf(left),
    word: f.timers.length > 1 ? tr("tileTimers", { n: f.timers.length }) : tr("tileTimer"),
    label: tr("tileTimerLeft", { label: first.label, left: leftOf(left) }),
    ...(first.length > 0 ? { amount: Math.min(1, Math.max(0, left / first.length)) } : {}),
    ...(left <= MINUTE ? { tone: "warning" as const } : {}),
  };
}

function progress(f: RailFacts, tr: Tr): Tile | null {
  const running = f.runs.filter((r) => r.state === "running");
  const her = f.one ?? { waiting: 0, working: 0, fleet: 0 };
  const n = f.tasks.length + running.length + her.waiting + her.working + her.fleet;
  if (n === 0) {
    const word = tr("tileWork");
    return f.one ? { id: "progress", value: "", glyph: "tasks", word, label: word } : null;
  }
  // Waiting for the person: the tile's word and colour. Running, as the label has always counted:
  // the tasks at work and the runs; the rest wait (submitted, or for the person).
  const waiting =
    f.tasks.filter((t) => t.status === "input_required").length + her.waiting + her.fleet;
  const working =
    f.tasks.filter((t) => t.status === "working").length + running.length + her.working;
  const known = f.tasks.flatMap((t) => (t.progress === undefined ? [] : [t.progress]));
  const amount = known.length ? known.reduce((a, b) => a + b, 0) / known.length : undefined;
  const one = n === 1 && amount !== undefined;
  return {
    id: "progress",
    value: one ? `${Math.round((amount ?? 0) * 100)}%` : String(n),
    word: waiting ? tr("tileNeedsYou") : tr("tileWorking"),
    label: tr("tasks", { r: working, w: n - working }),
    ...(amount !== undefined ? { amount } : {}),
    ...(waiting ? { tone: "warning" as const } : {}),
  };
}

function notify(f: RailFacts, tr: Tr): Tile | null {
  if (f.unread === undefined) return null;
  const n = f.unread;
  return {
    id: "notify",
    value: n ? (n > 99 ? "99+" : String(n)) : "",
    ...(n ? {} : { glyph: f.dnd ? "moon" : "bell" }),
    word: f.dnd ? tr("tileQuiet") : tr("tileAlerts"),
    label: f.dnd ? tr("tileNotifyQuiet", { n }) : tr("tileNotify", { n }),
  };
}

function sound(f: RailFacts, tr: Tr): Tile | null {
  const system = f.system;
  if (!system) return null;
  if (system.muted)
    return {
      id: "sound",
      value: "",
      glyph: "volume-off",
      word: tr("tileMuted"),
      label: tr("tileSoundMuted"),
      amount: 0,
    };
  return {
    id: "sound",
    value: String(system.volume),
    word: tr("tileSound"),
    label: tr("tileSoundAt", { n: system.volume }),
    amount: system.volume / 100,
  };
}

/** The battery's time left, in hours and minutes. */
const hoursLeft = (tr: Tr, minutes: number) =>
  tr("tileBatteryLeft", { h: Math.floor(minutes / 60), m: minutes % 60 });

function power(f: RailFacts, tr: Tr): Tile | null {
  const system = f.system;
  if (!system) return null;
  const wifi = system.wifi;
  const offline = wifi ? !wifi.on || !wifi.network : false;
  const wifiSaid = !wifi
    ? ""
    : !wifi.on
      ? tr("tileWifiOff")
      : wifi.network
        ? tr("tileOnWifi", { name: wifi.network })
        : tr("tileWifiNone");
  const { battery, charge, charging, minutesLeft } = system.power;
  if (battery && charge !== undefined) {
    const low = !charging && charge <= 20;
    const tone: Tone | undefined =
      !charging && charge <= 10 ? "danger" : low || offline ? "warning" : undefined;
    const parts = [
      tr("tileBatteryAt", { n: charge }),
      charging ? tr("tileCharging") : minutesLeft !== undefined ? hoursLeft(tr, minutesLeft) : "",
      wifiSaid,
    ];
    return {
      id: "power",
      value: `${charge}%`,
      word: offline && !low ? tr("tileNoWifi") : charging ? tr("tilePlugged") : tr("tileBattery"),
      label: parts.filter(Boolean).join(" · "),
      amount: charge / 100,
      ...(tone ? { tone } : {}),
    };
  }
  if (!wifi) return null;
  return {
    id: "power",
    value: "",
    glyph: offline ? "wifi-off" : "wifi",
    word: offline ? tr("tileNoWifi") : tr("tileWifi"),
    label: wifiSaid,
    ...(offline ? { tone: "warning" as const } : {}),
  };
}

function listen(f: RailFacts, tr: Tr, micSaid: string): Tile {
  // Another app holds the microphone: on now, the person's to stop. The desk's own is Eris.
  const others = f.captures.some((c) => c.caller !== "desk");
  if (others)
    return {
      id: "listen",
      value: "",
      glyph: "mic",
      word: tr("tileMicOn"),
      label: micSaid,
      tone: "danger",
      on: true,
    };
  if (f.listening || f.captures.length > 0)
    return {
      id: "listen",
      value: "",
      glyph: "mic",
      word: tr("tileListening"),
      label: f.captures.length > 0 ? micSaid : tr("listenOn"),
      tone: "star",
      on: true,
    };
  return {
    id: "listen",
    value: "",
    glyph: "mic",
    word: tr("tileListen"),
    label: tr("listenOff"),
    on: false,
  };
}

/**
 * The tiles in the rail's order: the clock, a timer and the work in progress (while there are
 * any), then the notifications, the sound, the battery or Wi-Fi, and listening. `micSaid` is the
 * microphone's label while anything captures (`mic.ts`).
 */
export function tilesOf(f: RailFacts, lang: Lang, tr: Tr, micSaid = ""): Tile[] {
  return [
    clock(f, lang, tr),
    timer(f, tr),
    progress(f, tr),
    notify(f, tr),
    sound(f, tr),
    power(f, tr),
    listen(f, tr, micSaid),
  ].filter((tile): tile is Tile => tile !== null);
}

/** The tiles that start a group: a rule stands before each. */
export const GROUP_STARTS: readonly RailId[] = ["notify", "arrange"];

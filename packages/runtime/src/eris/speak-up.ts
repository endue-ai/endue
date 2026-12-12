/**
 * Eris speaks up as the profile says (ADR 0502). What waits on the person goes on the desk's list
 * (`waiting.ts`): a routine's held call until it is answered or lapses, a routine run that failed
 * or hit its limit until summoning her lists it; a helper whose run needs input is read from the
 * desk's state. A held call and a helper's input are her questions (`ask-mount.ts`, ADR 0621);
 * each failed run, and each result that is ready (a routine run or a helper done), she
 * says first or not as `manner.interrupt` says, holding what do-not-disturb holds until it ends
 * (`manner.ts`). A line that comes while she listens or thinks waits until she is idle. At the
 * first show of a day she says the profile's greeting, unless the morning briefing is due and opens
 * with it (ADR 0626). Her lines are spoken aloud only when the
 * profile's `manner.voice` is on.
 */
import type {
  BridgeClient,
  Language,
  NotifyLevel,
  RoutineHeld,
  RoutineRun,
} from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import type { Helper } from "./delegation";
import { replyVoice } from "./local-voice";
import { dayOf, greetingDue, mannerOf, type NewsKind, speakFirst } from "./manner";
import { voiceIf } from "./mouth";
import { type Waiting, waitingFor, waitingLine, waitingNow, waitingText } from "./waiting";

/** The shell storage key of the last day she greeted. */
export const GREETED_KEY = "eris-greeted";
const DND = "desk.notify.dnd";
const DND_ALLOWS = "desk.notify.dnd-allows";
const FAILED = new Set<RoutineRun["state"]>(["failed", "limited"]);

export interface SpeakUpOptions {
  doc?: Document;
  /** Resolves once the desk has its profiles: the first show greets after it (at once without). */
  ready?: Promise<unknown>;
  /** Say a line aloud (the desk's voice by default); called only while her voice is on. */
  speak?: Parameters<typeof voiceIf>[1];
  /** Whether the morning briefing is due: it opens with the greeting, so this one waits (ADR 0626). */
  briefingDue?: () => boolean;
}

type Ctx = Pick<ShellCtx, "store" | "eris" | "wall" | "bridge" | "runtime">;

export function mountSpeakUp(
  ctx: Ctx,
  core: Pick<BridgeClient, "onEvent" | "call">,
  options: SpeakUpOptions = {},
): () => void {
  const { store } = ctx;
  const settings = ctx.runtime.settings;
  const doc = options.doc ?? (typeof document === "undefined" ? undefined : document);
  const list = waitingFor(store);
  const lang = (): Language => store.get().lang;
  const speak = options.speak ?? replyVoice(ctx.bridge.voice);
  const aloud = voiceIf(() => mannerOf(store.get()).voice, speak);
  const dnd = () => ({
    on: settings.get<boolean>(DND, false) === true,
    allows: settings.get<NotifyLevel[]>(DND_ALLOWS, ["error"]) ?? [],
  });

  // Lines held by do-not-disturb (with the item each is about), and lines waiting for her to be idle.
  let held: { id?: string; line: string }[] = [];
  const later: string[] = [];
  const busy = () => ["listening", "thinking"].includes(store.get().eris.state);
  const say = (line: string) => {
    if (busy()) {
      later.push(line);
      return;
    }
    ctx.eris.say(line);
    aloud(line, lang());
  };
  const tell = (kind: NewsKind, line: string, id?: string) => {
    const now = speakFirst(kind, mannerOf(store.get()), dnd());
    if (now === "say") say(line);
    else if (now === "hold") held.push({ ...(id ? { id } : {}), line });
  };
  const wait = (item: Waiting) => {
    if (list.has(item.id)) return;
    list.add(item);
    // A held call is her question to ask (ADR 0621): it only goes on the list here.
    if (item.kind !== "held") tell(item.kind, waitingText(lang(), item), item.id);
  };

  const names = new Map<string, string>();
  const heard = (call: RoutineHeld) => {
    const id = `held:${call.heldId}`;
    if (call.state !== "waiting") return list.remove(id);
    const name = names.get(call.routineId) ?? call.routineId;
    wait({ id, kind: "held", name, title: call.title });
  };
  const ran = (run: RoutineRun) => {
    names.set(run.routineId, run.name);
    if (FAILED.has(run.state)) wait({ id: `failed:${run.runId}`, kind: "failed", name: run.name });
    if (run.state === "done") tell("ready", erisText(lang(), "waits.ready", { name: run.name }));
  };
  const offEvents = core.onEvent((event) => {
    if (event.event !== "routines.changed") return;
    if (event.data.run) ran(event.data.run);
    if (event.data.held) heard(event.data.held);
  });
  // What already waits when the desk starts: on the list, never said again.
  void core.call("routines.list", {}).then(
    ({ routines, held: calls }) => {
      for (const { routine } of routines) names.set(routine.id, routine.name);
      for (const call of calls) {
        const name = names.get(call.routineId) ?? call.routineId;
        list.add({ id: `held:${call.heldId}`, kind: "held", name, title: call.title });
      }
    },
    () => {},
  );

  // A helper that ends done is a result; one that needs input is her question (ADR 0621).
  let helpers = new Map(store.get().helpers.map((h) => [h.id, h.state]));
  const helped = (rows: Helper[]) => {
    for (const h of rows) {
      const was = helpers.get(h.id);
      if (h.state === was) continue;
      if (h.state === "done") tell("ready", erisText(lang(), "waits.ready", { name: h.name }));
    }
    helpers = new Map(rows.map((h) => [h.id, h.state]));
  };

  let greeting = false;
  const greet = async () => {
    if (greeting || doc?.visibilityState === "hidden" || dnd().on) return;
    const manner = mannerOf(store.get());
    if (!greetingDue(manner, undefined, ctx.wall()) || options.briefingDue?.()) return;
    greeting = true;
    try {
      const last = await ctx.bridge.storage.get<string>(GREETED_KEY).catch(() => undefined);
      const now = ctx.wall();
      if (!greetingDue(manner, last, now)) return;
      await ctx.bridge.storage.set(GREETED_KEY, dayOf(now)).catch(() => {});
      say(manner.greeting);
    } finally {
      greeting = false;
    }
  };

  // Do-not-disturb ends: what it held and still stands, in one line; then the day's greeting.
  let wasDnd = dnd().on;
  const settingsChanged = (keys: string[]) => {
    if (!keys.includes(DND)) return;
    const on = dnd().on;
    const ended = wasDnd && !on;
    wasDnd = on;
    if (!ended) return;
    const waits = waitingNow(store);
    const ids = new Set(waits.map((w) => w.id));
    // Held lines about what no longer waits are dropped; results are said as they were.
    const stillWaits = held.some((h) => h.id && ids.has(h.id));
    const results = held.filter((h) => !h.id).map((h) => h.line);
    held = [];
    const lines = [...(stillWaits ? [waitingLine(lang(), waits)] : []), ...results];
    if (lines.length > 0) say(lines.join(" "));
    void greet();
  };

  const offs = [
    offEvents,
    store.watch((s) => s.helpers, helped),
    store.watch(
      (s) => s.eris.state,
      () => {
        if (!busy() && later.length > 0) say(later.splice(0).join(" "));
      },
    ),
    settings.onChange(settingsChanged),
  ];
  const visible = () => void greet();
  doc?.addEventListener("visibilitychange", visible);
  let mounted = true;
  void (options.ready ?? Promise.resolve()).then(
    () => {
      if (mounted) void greet();
    },
    () => {},
  );
  return () => {
    mounted = false;
    for (const off of offs) off();
    doc?.removeEventListener("visibilitychange", visible);
  };
}

/**
 * The walk through the system's permissions after the first run (ADR 0813). Where "Start as
 * suggested" kept "take me through the permissions", she starts it as the first run closes: one
 * permission at a time, she says what it is for and opens its page of the system's settings (or
 * the system's own prompt, for one never asked), then waits, reading the system's answer every
 * moment, and says what she can do now as soon as it is on, and goes on by herself. "다음" or no
 * skips one; later stops. Once accessibility is on, she finds the desk's row on the page and rings
 * it (ADR 0815). The calendar or reminders, once on, become the desk's sources, and for the
 * calendar she says tomorrow from it (setup-day.ts, ADR 0816). Where is kept on this computer
 * (`eris-setup-guide`), so a walk the system ends with "Quit & Reopen" (Screen Recording) goes on
 * after the desk starts again. She never clicks the system's switches: the person does (the system
 * ignores input that is not theirs). "Eris 설정" (ADR 0644) stays the walk anyone can ask for, step
 * by step.
 */
import type {
  BridgeClient,
  Language,
  SystemAccessNeed,
  SystemAccessState,
  SystemNeed,
} from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { abilitiesLine, featuresOf } from "./abilities";
import { erisText } from "./copy";
import { herVoice } from "./her-voice";
import { mannerOf } from "./manner";
import { voiceIf } from "./mouth";
import { answerOf, offersFor } from "./offer";
import { payoff } from "./setup-day";
import { skips } from "./setup-walk";

export const GUIDE = "desk.eris.setup.guide";
/** The walk under way: what is left and when its step began. */
export const GUIDE_KEY = "eris-setup-guide";
/** The permissions the walk goes through, in its order: what her everyday work rests on. */
export const GUIDED: readonly SystemNeed[] = [
  "accessibility",
  "screenRecording",
  "calendar",
  "reminders",
  "notifications",
];
const WALKED: ReadonlySet<SystemAccessState> = new Set(["denied", "restricted", "notAsked"]);
/** How often the system's answer is read while she waits. */
export const POLL_MS = 1_500;
/** How long she waits for one permission before she leaves the walk. */
export const WAIT_MS = 3 * 60_000;
/** How long after a step began a start of the desk still goes on with the walk. */
export const RESUME_MS = 30 * 60_000;
/** The system's settings, the one app whose interface the runtime may read (ADR 0815). */
export const SETTINGS_APP = "com.apple.systempreferences";
const SEE = { permission: "computer:see" as const, apps: [SETTINGS_APP] };
/** The desk as the system's lists name it: its bundle's name. */
export const LISTED_AS = "endue";
/** How deep the settings' page is searched for it. */
const FIND = { depth: 30, nodes: 4000, limit: 5 };
/** A row's switch, rung before the row's words. */
const TOGGLE = /switch|checkbox/i;
/** How long a ring shows (the most computer.point allows), and how often it is drawn again. */
const RING_SECONDS = 15;
export const RING_EVERY_MS = 14_000;

/** The permissions the walk would go through, of those the system holds for the desk. */
export function guidedQueue(needs: readonly SystemAccessNeed[]): SystemNeed[] {
  const state = new Map(needs.map((n) => [n.need, n.state]));
  return GUIDED.filter((need) => WALKED.has(state.get(need) ?? "unsupported"));
}

interface Kept {
  queue: SystemNeed[];
  at: number;
}

type Ctx = Pick<ShellCtx, "store" | "eris" | "bridge" | "runtime" | "wall">;

export interface GuideOptions {
  /** When the desk is ready for her, to go on with a walk a restart cut. */
  ready: Promise<unknown>;
  /** Say a line aloud (her voice on this desk by default, ADR 0773); called only while it is on. */
  speak?: Parameters<typeof voiceIf>[1];
  /** Overrides for tests. */
  poll?: number;
  wait?: number;
}

export function mountSetupGuide(
  ctx: Ctx,
  core: Pick<BridgeClient, "call">,
  options: GuideOptions,
): () => void {
  const { store, runtime } = ctx;
  const storage = ctx.bridge.storage;
  const offers = offersFor(store);
  const lang = (): Language => store.get().lang;
  const t = (key: Parameters<typeof erisText>[1], params?: Record<string, string | number>) =>
    erisText(lang(), key, params);
  const aloud = voiceIf(() => mannerOf(store.get()).voice, options.speak ?? herVoice(ctx));
  const say = (line: string) => {
    ctx.eris.say(line);
    aloud(line, lang());
  };
  const read = async (): Promise<SystemAccessNeed[]> =>
    (await core.call("system.access", {})).needs;
  const stateOf = async (need: SystemNeed) =>
    (await read().catch(() => [])).find((n) => n.need === need)?.state;
  const features = (need: SystemNeed) =>
    new Intl.ListFormat(lang(), { type: "conjunction" }).format(
      featuresOf(need).map((f) => t(`feature.${f}`)),
    );
  const words = (need: SystemNeed) => ({ need: t(`need.${need}`), features: features(need) });

  let gone = false;
  /** The step under way; a newer one or a stop ends it. */
  let walking = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stop = async () => {
    walking += 1;
    clearTimeout(timer);
    await storage.set(GUIDE_KEY, null).catch(() => {});
  };

  /** `need` is on: she says what it gives, and what it brought at once (its source, tomorrow). */
  const granted = async (need: SystemNeed) => {
    say(t("guide.granted", words(need)));
    const more = await payoff(core, need, lang(), ctx.wall()).catch(() => undefined);
    if (more && !gone) say(more);
  };

  const end = async () => {
    await stop();
    const needs = await read().catch(() => []);
    say(needs.length > 0 ? `${t("guide.done")} ${abilitiesLine(lang(), needs)}` : t("guide.done"));
  };

  /** The step at the head of `queue`: open it, then wait for the system's yes. */
  const step = async (queue: SystemNeed[]): Promise<void> => {
    const [need, ...rest] = queue;
    if (gone) return;
    if (!need) return end();
    const mine = ++walking;
    clearTimeout(timer);
    await storage.set(GUIDE_KEY, { queue, at: ctx.wall() } satisfies Kept).catch(() => {});
    const now = new Map((await read().catch(() => [])).map((n) => [n.need, n.state]));
    // Already on (allowed in another way meanwhile): on to the next.
    if (now.get(need) === "granted") return step(rest);
    // A page of the settings opens (not the system's prompt), and she can read it: she rings the row.
    const rings =
      need !== "accessibility" &&
      now.get("accessibility") === "granted" &&
      now.get(need) !== "notAsked";
    say(t("guide.step", words(need)));
    offers.follow({
      until: ctx.wall() + (options.wait ?? WAIT_MS),
      take: (line) => {
        if (mine !== walking) return undefined;
        const answer = answerOf(line);
        if (skips(line) || answer === "no") {
          void step(rest);
          return t("guide.skipped");
        }
        if (answer === "later") {
          void stop();
          return t("setup.later");
        }
        return undefined;
      },
    });
    await core.call("system.accessOpen", { need }).catch(() => {});
    const until = ctx.wall() + (options.wait ?? WAIT_MS);
    let rung = Number.NEGATIVE_INFINITY;
    const watch = async () => {
      if (gone || mine !== walking) return;
      if (rings && ctx.wall() - rung >= RING_EVERY_MS && (await ring())) rung = ctx.wall();
      if ((await stateOf(need)) === "granted") {
        if (mine !== walking) return;
        await granted(need);
        return mine === walking ? step(rest) : undefined;
      }
      if (ctx.wall() >= until) {
        await stop();
        return say(t("setup.later"));
      }
      timer = setTimeout(() => void watch(), options.poll ?? POLL_MS);
    };
    timer = setTimeout(() => void watch(), options.poll ?? POLL_MS);
  };

  /** Ring the desk's row in the settings in front; false where it is not found (yet). */
  const ring = async (): Promise<boolean> => {
    const found = await core
      .call("computer.ax.find", { title: LISTED_AS, exact: true, ...FIND, scope: SEE })
      .catch(() => undefined);
    const shown = (found?.elements ?? []).filter(
      (e) => e.frame && e.frame.width > 0 && e.frame.height > 0,
    );
    const target = shown.find((e) => TOGGLE.test(`${e.role} ${e.subrole ?? ""}`)) ?? shown[0];
    if (!target?.frame) return false;
    await core
      .call("computer.point", {
        frame: target.frame,
        caption: t("guide.point"),
        seconds: RING_SECONDS,
        scope: SEE,
      })
      .catch(() => {});
    return true;
  };

  const start = async () => {
    const queue = guidedQueue(await read());
    if (queue.length === 0) return { walking: false };
    say(t("guide.lead", { count: queue.length }));
    void step(queue);
    return { walking: true, count: queue.length };
  };

  /** A walk a restart cut (the system's "Quit & Reopen"): go on where it was. */
  const resume = async () => {
    const kept = await storage.get<Kept>(GUIDE_KEY).catch(() => undefined);
    if (!kept?.queue?.length) return;
    if (ctx.wall() - kept.at > RESUME_MS) return void storage.set(GUIDE_KEY, null).catch(() => {});
    const [need, ...rest] = kept.queue;
    if (need && (await stateOf(need)) === "granted") {
      await granted(need);
      return step(rest);
    }
    say(t("guide.back"));
    return step(kept.queue);
  };
  void options.ready.then(() => (gone ? undefined : resume())).catch(() => {});

  const offCommand =
    runtime.commands?.define(GUIDE, {
      title: () => t("guide.title"),
      owner: "desk",
      run: (_args, from) => {
        if (from.caller && from.caller !== "palette")
          throw Error("Only the desk and the person start the walk");
        return start();
      },
    }) ?? (() => {});
  return () => {
    gone = true;
    walking += 1;
    clearTimeout(timer);
    offCommand();
  };
}

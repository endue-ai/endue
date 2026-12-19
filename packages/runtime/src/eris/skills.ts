/**
 * Skills (ADR 0833): a task Eris learns from one demonstration, or a way of her own that worked,
 * kept as a protocol (ADR 0622) of steps on the computer with blanks. Two ways in:
 *
 * - Her way: when a turn of hers that acted on the computer ends well and its trail
 *   (computer.steps.trail) wrote every act as a step, she offers once "Shall I remember how I did
 *   this?"; a yes opens the card. A repair of a skill's step and a way already kept are not offered.
 * - The person's: "watch this" starts computer.watch.start (the banner says she watches, over
 *   every app, the whole time); "done" or the banner's Done ends it (computer.watched), "never
 *   mind" drops it, and the stop of computer use ends it too. The card shows what she saw.
 *
 * The card's Keep saves the skill under its name, refused like a teaching (her own words, too long,
 * a name taken or said by a built-in command), and with a time makes a routine that runs it
 * through `desk.eris.skills.run`, the tool she also calls when asked for a skill by name.
 */
import type { BridgeClient, BridgeEvent, Language, Routine } from "@endue-ai/bridge";
import { CommandError } from "../commands";
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import { OFFER_MS, offersFor } from "./offer";
import { refusalOf } from "./protocol-teach";
import { takeProtocol } from "./protocol-run";
import {
  MAX_PHRASES,
  PROTOCOLS,
  type Protocol,
  phraseKey,
  protocolsOf,
  VOICE_KNOWS,
} from "./protocols";
import { type Choice, skillCard } from "./skill-card";
import { isRepair } from "./skill-run";
import { type Draft, draftOf, keepable } from "./skill-steps";
import { useSkillLines } from "./skill-take";
import { watchWordOf } from "./skill-words";

export const RUN_SKILL = "desk.eris.skills.run";
const SEE = { permission: "computer:see" } as const;
const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri"] as const;

export const RUN_SKILL_TOOL = {
  description:
    "Run one of the person's skills: a task on the computer they showed you once or you kept, by its name. It does the steps as your acts, with the person's approvals, and says how it went.",
  args: {
    type: "object",
    properties: { name: { type: "string", minLength: 1, maxLength: 60 } },
    required: ["name"],
    additionalProperties: false,
  },
};

type Ctx = Pick<ShellCtx, "store" | "eris" | "runtime" | "wall">;
type Core = Pick<BridgeClient, "onEvent" | "call">;
type Key = Parameters<typeof erisText>[1];

/** What a way of steps is, for "already kept" and "she said no": its apps, acts and names. */
const signature = (steps: readonly { app: string; act: string; title?: string }[]) =>
  steps.map((s) => `${s.app}|${s.act}|${s.title ?? ""}`).join("\n");

const codeOf = (error: unknown) => (error as { code?: string } | undefined)?.code;

/** A short, stable id for the routine of a skill. */
function routineId(name: string): string {
  let hash = 0x811c9dc5;
  for (const char of name) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  return `skill-${hash.toString(16).padStart(8, "0")}`;
}

export function mountSkills(root: HTMLElement, ctx: Ctx, core: Core): () => void {
  const { store } = ctx;
  const settings = ctx.runtime.settings;
  const lang = (): Language => store.get().lang;
  const t = (key: Key, params?: Record<string, string | number>) => erisText(lang(), key, params);
  const protocols = () => protocolsOf(settings.get<unknown>(PROTOCOLS, []));
  let watching = false;
  /** Ways she offered and the person said no to, this session. */
  const declined = new Set<string>();
  /** Per turn, whether a call of it failed: a way with a failure in it is not offered. */
  const failed = new Set<string>();

  const keptWays = () =>
    new Set(
      protocols().map((p) => signature(p.steps.flatMap((s) => (s.kind === "act" ? [s] : [])))),
    );

  /** Why `name` cannot be a skill's name, in words, or undefined. */
  const refused = async (name: string): Promise<string | undefined> => {
    if (!name) return t("skill.card.nameNeeded");
    const refusal = refusalOf({ phrase: name, steps: [name], wins: false });
    if (refusal) return t(`protocol.refuse.${refusal}`, { phrase: name });
    if (protocols().some((p) => phraseKey(p.phrase) === phraseKey(name)))
      return t("skill.card.nameTaken", { name });
    if (protocols().length >= MAX_PHRASES) return t("skill.card.full");
    const knows = (await ctx.runtime.commands
      .run(VOICE_KNOWS, { text: name, lang: lang() })
      .catch(() => undefined)) as { command?: boolean; shortcut?: string } | undefined;
    return knows?.command || knows?.shortcut ? t("skill.card.nameClash", { name }) : undefined;
  };

  const routineOf = (name: string, choice: Choice & { at: string }): Routine => ({
    id: routineId(name),
    name: name.slice(0, 100),
    when: {
      at: [choice.at],
      ...(choice.days === "weekdays" ? { days: [...WEEKDAYS] } : {}),
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
    line: t("skill.routine.line", { name }),
    allow: [RUN_SKILL],
    output: "notice",
    missed: "skip",
    enabled: true,
  });

  const keep = async (draft: Draft, choice: Choice): Promise<string | undefined> => {
    const why = await refused(choice.name);
    if (why) return why;
    const skill: Protocol = {
      phrase: choice.name,
      steps: draft.steps,
      ...(draft.blanks.length > 0 ? { blanks: draft.blanks } : {}),
    };
    settings.set(PROTOCOLS, [...protocols(), skill]);
    const at = choice.at;
    if (at) await core.call("routines.set", { routine: routineOf(choice.name, { ...choice, at }) });
    ctx.eris.say(
      at ? t("skill.keptAt", { name: choice.name, at }) : t("skill.kept", { name: choice.name }),
    );
    return undefined;
  };
  const card = skillCard(root, ctx, keep);

  const start = (): Promise<string> =>
    core.call("computer.watch.start", { scope: SEE }).then(
      () => {
        watching = true;
        return t("skill.watching");
      },
      (error: unknown) => {
        const code = codeOf(error);
        if (code === "unsupported") return t("skill.cantWatch");
        if (code === "cancelled") return t("skill.stopped");
        return code === "permission_denied" ? t("skill.needsAccess") : t("skill.watchFailed");
      },
    );

  const stop = (keepIt: boolean): Promise<string> => {
    watching = false;
    return core.call("computer.watch.stop", { keep: keepIt, scope: SEE }).then(
      // A kept watch comes back as computer.watched, which opens the card and says so.
      () => (keepIt ? "" : t("skill.dropped")),
      () => t("skill.watchFailed"),
    );
  };

  const offerHers = async (turn: string) => {
    const task = store.get().erisTasks.find((x) => x.turnId === turn);
    if (task && isRepair(store, task.line)) return;
    const trail = await core
      .call("computer.steps.trail", { turn, scope: SEE })
      .catch(() => undefined);
    if (!trail || !keepable(trail)) return;
    const way = signature(trail.steps);
    if (declined.has(way) || keptWays().has(way)) return;
    const line = t("skill.offer");
    ctx.eris.say(line);
    offersFor(store).ask({
      id: "skill.keep",
      until: ctx.wall() + OFFER_MS,
      yes: () => card.open(draftOf(trail.steps, 0, "hers")),
      no: () => void declined.add(way),
    });
  };

  const heard = (event: BridgeEvent) => {
    if (event.event === "computer.watched") {
      watching = false;
      const { steps, left } = event.data;
      if (steps.length === 0) return ctx.eris.say(t("skill.watchedNone"));
      ctx.eris.say(t("skill.watched", { count: steps.length }));
      card.open(draftOf(steps, left, "watched"));
    } else if (event.event === "computer.activity") {
      const state = event.data.state;
      if (state === "watching") watching = true;
      else if (state === "watched") watching = false;
      else if (state === "stopped" && watching) {
        // The stop of computer use ends a watch: what was seen goes.
        void stop(false).then((said) => said && ctx.eris.say(said));
      }
    } else if (event.event === "brain.turn") {
      const { turnId, kind, tool } = event.data;
      if (kind === "tool-result" && tool?.ok === false) failed.add(turnId);
      else if (kind === "completed" || kind === "error") {
        const clean = kind === "completed" && !event.data.reason && !failed.has(turnId);
        failed.delete(turnId);
        if (clean) void offerHers(turnId).catch(() => {});
      }
    }
  };

  const take = (line: string): Promise<string> | undefined => {
    const word = watchWordOf(line);
    if (word === "watch") return watching ? Promise.resolve(t("skill.watching")) : start();
    if (!watching || !word) return undefined;
    return stop(word === "done");
  };

  const offs = [
    core.onEvent(heard),
    useSkillLines(store, take),
    ctx.runtime.commands.define(RUN_SKILL, {
      title: () => t("skill.tool"),
      keywords: ["skill", "run", "eris", "스킬", "에리스"],
      owner: "desk",
      run: (args) => {
        const name = String((args as { name?: unknown } | undefined)?.name ?? "").trim();
        const skill = protocols().find((p) => phraseKey(p.phrase) === phraseKey(name));
        if (!skill) throw new CommandError("failed", `No skill is named ${name}`);
        const started = takeProtocol(ctx, skill.phrase);
        if (!started) throw new CommandError("failed", `${name} did not start`);
        return started.then((said) => ({ started: true, said }));
      },
      agent: RUN_SKILL_TOOL,
    }),
  ];
  return () => {
    for (const off of offs) off();
    card.dispose();
    if (watching)
      void core.call("computer.watch.stop", { keep: false, scope: SEE }).catch(() => {});
  };
}

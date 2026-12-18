/**
 * "Eris 설정" (JV-20b, ADR 0644): she walks through each permission this computer has that is not
 * allowed (denied, restricted, never asked), one at a time, saying what it is for. Each is answered
 * in words, read first while it waits (a follower, ADR 0629): yes opens it, or asks for one never
 * asked (system.accessOpen); no or "다음" goes on; later stops, and "Eris 설정" again starts over
 * with what is still off. At the end she says what she can do now. The first time Listening is on
 * with the microphone allowed, she offers the walk once (kept on this computer).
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
import { HEY_SETTING } from "./hey";
import { mannerOf } from "./manner";
import { voiceIf } from "./mouth";
import { answerOf, OFFER_MS, offersFor } from "./offer";

export const SETUP = "desk.eris.setup";
/** Whether she offered the walk once already. */
export const SETUP_OFFERED_KEY = "eris-setup-offered";

const WALKED: ReadonlySet<SystemAccessState> = new Set(["denied", "restricted", "notAsked"]);

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[.!?,。！？，、「」"'“”‘’«»\-~]/g, " ")
    .replace(/\s+/g, "")
    .trim();

const ASKS = [
  "eris 설정",
  "에리스 설정",
  "엘리스 설정",
  "eris 설정해 줘",
  "에리스 설정해 줘",
  "엘리스 설정해 줘",
  "eris 설정하기",
  "eris 권한 설정",
  "에리스 권한 설정",
  "set up eris",
  "eris setup",
  "set eris up",
  "erisの設定",
  "エリスの設定",
  "erisを設定して",
  "设置 eris",
  "eris 设置",
  "设置一下 eris",
  "configurer eris",
  "configure eris",
  "eris einrichten",
  "richte eris ein",
].map(plain);
const ASKED = new Set(ASKS);

const SKIPS = [
  "건너뛰어",
  "건너뛰기",
  "건너뛸게",
  "다음",
  "넘어가",
  "skip",
  "next",
  "スキップ",
  "次",
  "跳过",
  "下一个",
  "suivant",
  "passe",
  "überspringen",
  "weiter",
].map(plain);

/** Whether a typed line asks for the walk, and nothing more. */
export function setupIntent(text: string): boolean {
  return ASKED.has(plain(text));
}

/** Whether a line asks to skip the permission in front ("다음", "skip"). */
export const skips = (line: string) => SKIPS.includes(plain(line));

type Ctx = Pick<ShellCtx, "store" | "eris" | "bridge" | "runtime" | "wall">;

export interface SetupWalkOptions {
  /** Say a line aloud (her voice on this desk by default, ADR 0773); called only while it is on. */
  speak?: Parameters<typeof voiceIf>[1];
}

export function mountSetupWalk(
  ctx: Ctx,
  core: Pick<BridgeClient, "call">,
  options: SetupWalkOptions = {},
): () => void {
  const { store, runtime } = ctx;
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
  const walked = (needs: SystemAccessNeed[]) =>
    needs.filter((n) => WALKED.has(n.state)).map((n) => n.need);
  const stepLine = (need: SystemNeed) => {
    const words = featuresOf(need).map((f) => t(`feature.${f}`));
    const features = new Intl.ListFormat(lang(), { type: "conjunction" }).format(words);
    return t("setup.step", { need: t(`need.${need}`), features });
  };
  const leadLine = (queue: SystemNeed[]) =>
    `${t("setup.lead", { count: queue.length })} ${stepLine(queue[0] as SystemNeed)}`;

  /** Read the next line for the step at the head of `queue`. */
  const follow = (queue: SystemNeed[]) => {
    const [need, ...rest] = queue;
    if (!need) return;
    offers.follow({
      until: ctx.wall() + OFFER_MS,
      take: (line) => {
        if (skips(line)) return next(rest);
        const answer = answerOf(line);
        if (answer === "later") return t("setup.later");
        if (answer === "no") return next(rest);
        if (answer !== "yes") return undefined;
        return core
          .call("system.accessOpen", { need })
          .catch(() => undefined)
          .then(() => next(rest));
      },
    });
  };

  /** The line for the next step, or the end; follows it once the follower before has gone. */
  const next = async (rest: SystemNeed[]): Promise<string> => {
    await Promise.resolve();
    if (rest.length > 0) {
      follow(rest);
      return stepLine(rest[0] as SystemNeed);
    }
    const needs = await read().catch(() => []);
    return needs.length > 0
      ? `${t("setup.done")} ${abilitiesLine(lang(), needs)}`
      : t("setup.done");
  };

  const walk = async () => {
    const needs = await read();
    const queue = walked(needs);
    if (queue.length === 0) return say(abilitiesLine(lang(), needs));
    follow(queue);
    say(leadLine(queue));
  };

  let offering = false;
  /** The first time Listening is on with the microphone allowed: the walk, offered once. */
  const offerOnce = async () => {
    if (offering || (await ctx.bridge.storage.get<boolean>(SETUP_OFFERED_KEY))) return;
    offering = true;
    try {
      const needs = await read();
      const mic = needs.find((n) => n.need === "microphone")?.state;
      const queue = walked(needs);
      if (mic !== "granted" || queue.length === 0) return;
      await ctx.bridge.storage.set(SETUP_OFFERED_KEY, true);
      offers.follow({
        until: ctx.wall() + OFFER_MS,
        take: (line) => {
          const answer = answerOf(line);
          if (answer === "no") return t("offer.no");
          if (answer === "later") return t("offer.later");
          if (answer !== "yes") return undefined;
          return Promise.resolve().then(() => {
            follow(queue);
            return leadLine(queue);
          });
        },
      });
      say(t("setup.offer"));
    } finally {
      offering = false;
    }
  };

  const offCommand =
    runtime.commands?.define(SETUP, {
      title: () => t("setup.title"),
      owner: "desk",
      keywords: ["set up eris", "permissions", "Eris 설정", "권한 설정"],
      run: walk,
    }) ?? (() => {});
  const offHey =
    runtime.settings?.onChange((keys) => {
      if (keys.includes(HEY_SETTING) && runtime.settings.get<unknown>(HEY_SETTING) === true)
        void offerOnce().catch(() => {});
    }) ?? (() => {});
  return () => {
    offCommand();
    offHey();
  };
}

/**
 * Her teaching marks that stay (ADR 0787): the rings she leaves on the screen, numbered by step and
 * joined by arrows, while the person follows them. The shell draws them; the runtime counts them
 * from the core's events (`computer.point` with `stay`, `computer.point.clear`, the stop), so the
 * HUD can offer Clear and "지워" can take them away without a brain. `desk.eris.unmark` clears them
 * (Search Desk, the HUD, a typed or spoken "표시 지워"); a bare "지워" clears them only while some
 * stay. They go on their own an hour after the last one was put.
 */
import type { BridgeClient, BridgeEvent, Language } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import { herVoice } from "./her-voice";
import { mannerOf } from "./manner";
import { voiceIf } from "./mouth";
import type { TalkDeps } from "./talk-types";

export const UNMARK = "desk.eris.unmark";
/** The most marks that stay at once, as the shell keeps them (desk-overlay `KEPT`). */
export const KEPT = 9;
/** How long the marks stay after the last one was put. */
export const KEEP_MS = 60 * 60 * 1000;

type Core = Pick<BridgeClient, "call" | "onEvent">;
type Ctx = Pick<ShellCtx, "store" | "eris" | "runtime" | "ticker" | "bridge">;

/** Lines that always ask to clear the marks, in the desk's six languages. */
const CLEAR = [
  "표시 지워",
  "표시 지워줘",
  "표시 다 지워",
  "표시 다 지워줘",
  "표시 없애",
  "표시 없애줘",
  "화면 표시 지워",
  "마크 지워",
  "clear the marks",
  "clear marks",
  "clear the steps",
  "remove the marks",
  "印を消して",
  "マークを消して",
  "印を全部消して",
  "清除标记",
  "把标记清除",
  "擦掉标记",
  "efface les marques",
  "enlève les marques",
  "lösch die markierungen",
  "markierungen löschen",
  "entferne die markierungen",
];
/** Lines that clear them only while some stay: alone they could mean anything. */
const BARE = [
  "지워",
  "지워줘",
  "다 지워",
  "다 지워줘",
  "이제 지워",
  "clear",
  "clear it",
  "clear them",
  "clear that",
  "消して",
  "消去して",
  "清除",
  "擦掉",
  "efface",
  "efface tout",
  "lösch das",
  "alles löschen",
];

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[.!?,。！？，「」"“”‘’«»]/g, " ")
    .replace(/\s+/g, "")
    .trim();
const CLEARS = new Set(CLEAR.map(plain));
const BARES = new Set(BARE.map(plain));

/** Whether `text` asks to clear the marks; a bare "지워" counts only while some `stay`. */
export function unmarkIntent(text: string, stay: boolean): boolean {
  const line = plain(text);
  return CLEARS.has(line) || (stay && BARES.has(line));
}

/** The marks that stay, as the core told of them: each one's step, or null. */
export class Kept {
  #steps: (number | null)[] = [];
  readonly #listeners = new Set<() => void>();

  count(): number {
    return this.#steps.length;
  }

  /** What `event` changed; true when the count or the steps did. */
  heard(event: BridgeEvent): boolean {
    if (event.event === "computer.point" && event.data.stay === true) {
      const step = event.data.step ?? null;
      const steps = this.#steps.filter((s) => step === null || s !== step);
      steps.push(step);
      this.#set(steps.slice(-KEPT));
      return true;
    }
    const stopped = event.event === "computer.activity" && event.data.state === "stopped";
    if (event.event === "computer.point.clear" || stopped) {
      const had = this.#steps.length > 0;
      this.#set([]);
      return had;
    }
    return false;
  }

  watch(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #set(steps: (number | null)[]): void {
    this.#steps = steps;
    for (const listener of [...this.#listeners]) listener();
  }
}

const kepts = new WeakMap<object, Kept>();
/** The marks that stay on the desk with `store`: the HUD reads them, whichever mounts first. */
export function keptFor(store: object): Kept {
  const known = kepts.get(store);
  if (known) return known;
  const kept = new Kept();
  kepts.set(store, kept);
  return kept;
}

export interface MarksOptions {
  /** Say a line aloud (her voice on this desk by default); called only while it is on. */
  speak?: Parameters<typeof voiceIf>[1];
}

/** Count the marks that stay, define `desk.eris.unmark`, and clear them an hour after the last. */
export function mountMarks(ctx: Ctx, core: Core, options: MarksOptions = {}): () => void {
  const lang = (): Language => ctx.store.get().lang;
  const kept = keptFor(ctx.store);
  const aloud = voiceIf(() => mannerOf(ctx.store.get()).voice, options.speak ?? herVoice(ctx));
  const clear = () =>
    core.call("computer.point.clear", { scope: { permission: "computer:see" } }).then(
      () => true,
      () => false,
    );
  let timer: (() => void) | undefined;
  const off = core.onEvent((event) => {
    if (!kept.heard(event)) return;
    timer?.();
    timer = undefined;
    if (event.event === "computer.point" && kept.count() > 0)
      timer = ctx.ticker.after(KEEP_MS, () => {
        timer = undefined;
        void clear();
      });
  });
  const undefine =
    ctx.runtime.commands?.define(UNMARK, {
      title: () => erisText(lang(), "marks.title"),
      owner: "desk",
      keywords: [
        "clear",
        "marks",
        "steps",
        "eris",
        "지워",
        "표시",
        "消す",
        "清除",
        "effacer",
        "löschen",
      ],
      run: async (args?: unknown) => {
        const had = kept.count();
        const cleared = had > 0 && (await clear());
        const said = erisText(
          lang(),
          had === 0 ? "marks.none" : cleared ? "marks.cleared" : "marks.failed",
        );
        if (!(args as { quiet?: boolean } | undefined)?.quiet) {
          ctx.eris.say(said);
          aloud(said, lang());
        }
        return { said };
      },
    }) ?? (() => {});
  return () => {
    off();
    undefine();
    timer?.();
  };
}

/**
 * Her spoken answer with "표시 지워" answered first, and a bare "지워" while marks stay: the marks go
 * and her line is her answer, which her voice turn says. Any other line goes to `answer`.
 */
export function marksFirst(
  ctx: Pick<ShellCtx, "runtime" | "store">,
  answer: TalkDeps["answer"],
): TalkDeps["answer"] {
  return async (text, soFar, voice, ...clock) => {
    const commands = ctx.runtime.commands;
    const stay = keptFor(ctx.store).count() > 0;
    if (!unmarkIntent(text, stay) || !commands?.has(UNMARK))
      return answer(text, soFar, voice, ...clock);
    const done = (await commands.run(UNMARK, { quiet: true })) as { said?: string } | undefined;
    return { text: done?.said ?? "" };
  };
}

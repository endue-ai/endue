import type { BrainTurnReason, WordTime } from "../bridge/types";
import { activeMode } from "../modes/profiles";
import { moveEris } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { attr, h, listen } from "../shell/dom";
import { draggable } from "../shell/drag";
import { answerSpoken, onAsking } from "./ask-mount";
import { echoEar } from "./barge";
import { erisText } from "./copy";
import { BODY } from "./draw";
import { audioContext, openMic } from "./ear";
import { EARCONS_SETTING, earconContext, earconOf, earcons } from "./earcons";
import { mountErrands } from "./errand";
import { moonsOf } from "./faces";
import { mountFleetCard } from "./fleet-card";
import { FOLLOW_UP_SETTING, followUpOf, showFollow } from "./follow";
import { askHearing } from "./hearing-model";
import { wantsHelpers } from "./helper-intent";
import { heyFor } from "./hey-mount";
import { mountHud, withHud } from "./hud-mount";
import { erisKeys } from "./keys";
import { doingOf, labelOf, poseOf, watchWaiting } from "./label";
import { erisVoices, offerVoice, warmVoice } from "./local-voice";
import { mannerOf } from "./manner";
import { mindOf } from "./mind";
import { defineModelCommands } from "./model";
import { voiceIf } from "./mouth";
import { answerProgress, mountProgress } from "./progress-mount";
import { atWork, Pace, pillOf, placeOf, Rest, roomOf, showRest, watchCard } from "./rest";
import { SoulText } from "./SoulText";
import { mountSaid } from "./said";
import { workingMoons } from "./satellites";
import { createScene } from "./scene";
import type { ErisState } from "./states";
import { defineStop, stopAll, watchListening } from "./stop";
import { defineSummon } from "./summon";
import { mountTurns, type TurnHandle } from "./turn";
import { undoIntent } from "./undo-intent";
import { type Cue, louder, PULSE_TO_RIM_MS, Voice } from "./voice";

const DEFAULT_TOP = 40;
const CUES: Partial<Record<ErisState, Cue>> = { listening: "listen", thinking: "think" };
const SYLLABLE_PULSE = 0.75;

export interface ErisHandle {
  say(text: string, words?: WordTime[]): void;
  /** A failed turn (FT-01): her sentence, kept with what fixes it, and her oops. */
  fail(text: string, reason: BrainTurnReason, again?: () => void): void;
  setState(state: ErisState): void;
  /** A typed line's turn: its card (FT-06), fed as the line goes; `about`, the windows it names. */
  turn(line: string, about?: string[]): TurnHandle;
  /** Start a spoken turn (or, while she listens, stop listening and answer). */
  talk(): void;
  dispose(): void;
}

export function mountEris(
  root: HTMLElement,
  ctx: ShellCtx,
  layout: () => { x: number; y: number } | null,
): ErisHandle {
  const scene = createScene(ctx.store.get().eris.state, ctx.ticker.now());
  scene.body.append(mindOf(document));
  const soul = new SoulText({
    style: () => ctx.store.get().eris.soul,
    reduced: ctx.reduced,
  });
  const el = h(
    "div",
    {
      class: "eris",
      role: "button",
      tabindex: "0",
      "aria-label": ctx.tr("erisLabel"),
      "data-state": "idle",
    },
    h("span", { class: "eris-ring", "aria-hidden": "true" }),
    h("span", { class: "eris-anchor", "aria-hidden": "true" }),
    scene.body,
  );
  root.append(el, soul.live);
  // The card's changes are said where her lines are, once per change.
  const turns = mountTurns(
    ctx,
    (text) => {
      soul.live.textContent = text;
    },
    () => progress.board,
  );
  // Her HUD over other apps hears what her lines show (ADR 0604).
  const eye = mountHud(ctx, (line, mark) => said.shown(line, mark));
  const said = withHud(mountSaid(root, ctx, soul.el, turns.card), eye.hud);

  const voice = new Voice();
  let dragging: { x: number; y: number } | null = null;
  const rest = new Rest();
  const pill = () => pillOf(root);
  const pace = new Pace(ctx.ticker);
  const wake = () => pace.wake();

  /** Speak her line and time the pulses on the rim to its words. */
  const speakLine = (text: string, words: WordTime[] | undefined, pulses?: number[]) => {
    const now = ctx.ticker.now();
    const voiced = words !== undefined;
    let start = now;
    if (said.say(text)) {
      soul.stop(now);
      soul.live.textContent = text;
    } else start = soul.say(text, now, words, voiced ? PULSE_TO_RIM_MS : 0).start;
    const times = pulses ?? words?.map((w) => w.at);
    // Syllables come closer together than words: smaller pulses keep each one distinct at the rim.
    const amplitude = pulses ? SYLLABLE_PULSE : 1;
    if (voiced && times)
      voice.speak(
        times.map((at) => start + at),
        amplitude,
      );
    ctx.store.set((s) => ({ eris: { ...s.eris, state: "idle", saying: text } }));
    return start;
  };
  const setState = (state: ErisState) => {
    ctx.store.set((s) => ({ eris: { ...s.eris, state } }));
  };
  /** A failed turn (FT-01): her sentence, kept with what fixes it, and her oops. */
  const fail = (text: string, reason: BrainTurnReason, again?: () => void) => {
    // The person stopped it (FT-06): a plain line, no oops; her turn's card says how it ended.
    if (reason === "stopped") {
      speakLine(text, undefined);
      return;
    }
    said.fail(text, reason, again);
    soul.stop(ctx.ticker.now());
    soul.live.textContent = text;
    setState("oops");
  };
  const errands = mountErrands(
    () => (root.closest(".shell") as HTMLElement | null) ?? document.body,
    ctx,
  );
  const unmounted = new AbortController();
  const erisMode = () => activeMode(ctx.store.get())?.eris;
  const told = () =>
    ctx.runtime.notify({ caller: "desk", title: erisText(ctx.store.get().lang, "voice.cloudOn") });
  const { aloud, ear } = erisVoices(ctx.bridge.voice, erisMode, told, ctx.bridge.audio.out);
  const speakReply: typeof aloud = (text, lang) => {
    const shell = root.closest<HTMLElement>(".shell") ?? root;
    if (ctx.bridge.voice) void offerVoice(ctx.bridge.voice, shell, lang, unmounted.signal);
    return aloud(text, lang);
  };
  const mouth = voiceIf(() => mannerOf(ctx.store.get()).voice, speakReply);
  // How far along she is (JV-25, ADR 0670): on her card and HUD, and said at milestones.
  const progress = mountProgress(ctx, {
    card: turns.card,
    hud: eye.hud,
    speak: (line) => mouth(line, ctx.store.get().lang) ?? undefined,
    show: (line) => void speakLine(line, undefined),
    announce: (line) => {
      soul.live.textContent = line;
    },
  });
  const hey = heyFor(ctx, () => talk, wake);
  const sounds = earcons({
    on: () => ctx.runtime.settings.get<unknown>(EARCONS_SETTING) !== false,
    context: earconContext,
  });
  // Her spoken turn, counted for how she does (ADR 0665).
  const talk = hey.talk({
    lang: () => ctx.store.get().lang,
    openEar: hey.first(async (signal) => {
      // Made inside the click, so the page lets it run once the person allows the microphone.
      const audio = audioContext();
      const { lang } = ctx.store.get();
      await askHearing(ctx.bridge.hearing, root, lang, signal);
      const granted = await ctx.bridge.perm.request("mic").catch(() => false);
      if (!granted || signal.aborted) {
        void audio?.close();
        return "refused";
      }
      warmVoice(ctx.bridge.voice, lang);
      return (await openMic(lang, audio, ctx.bridge.audio, ear)) ?? "none";
    }),
    // A spoken line runs the same agentic loop as a typed one, so its hand-offs are drawn too
    // (ADR 0089), and she speaks once every errand is back.
    answer: async (text) => {
      const answered = answerSpoken(ctx, text); // ADR 0621, 0623, 0625, 0650
      if (answered) return { text: await answered };
      // "How far along?" while she works: answered, the work goes on (ADR 0670).
      const asked = answerProgress(ctx, text);
      if (asked) return { text: asked.line };
      if (wantsHelpers(text)) {
        await ctx.runtime.commands.run("desk.eris.helpers");
        return { text: erisText(ctx.store.get().lang, "helpers.title") };
      }
      // "되돌려", "다시 해", "방금 뭐 했어?": her line, spoken as her answer (JV-19).
      const undo = undoIntent(text);
      if (undo && ctx.runtime.commands.has(undo)) {
        const done = (await ctx.runtime.commands.run(undo, { quiet: true })) as { said?: string };
        return { text: done?.said ?? "" };
      }
      said.began(true);
      soul.stop(ctx.ticker.now());
      const turn = turns.begin(text, [], true);
      try {
        const step = (s: Parameters<typeof errands.step>[0]) => {
          errands.step(s);
          turn.step(s);
        };
        const reply = await ctx.bridge.brain.say(text, step, undefined, turn.hooks);
        turn.end(reply);
        return reply;
      } catch (error) {
        turn.end({ text: "", reason: "failed" });
        throw error;
      } finally {
        await errands.finish();
      }
    },
    hearing: (words) => said.hearing(words),
    typeInstead: (line) => {
      if (line) speakLine(line, undefined);
      // The talk line, with the caret in it.
      (root.ownerDocument.getElementById("composer-input") as HTMLInputElement | null)?.focus();
    },
    failed: (text, reason) => fail(text, reason),
    line: (text, words, pulses) => speakLine(text, words, pulses),
    voice: mouth,
    // While her voice plays through the desk, she hears the person cut in (ADR 0610).
    cutEar: () => echoEar(ctx.bridge.audio, ctx.store.get().lang),
    setState,
    hush: () => {
      const now = ctx.ticker.now();
      soul.stop(now);
      voice.hush(now);
    },
    // Hands-free use is the rail's Listening, wherever the desk can act on the computer.
    handsFree: () => (ctx.store.get().listening ? ctx.bridge.handsFree : undefined),
    listensAgain: () => !ctx.bridge.audio?.wake,
    followUp: () => followUpOf(ctx.runtime.settings.get<unknown>(FOLLOW_UP_SETTING)),
    // The one line a heard line ended with and its mark, kept until the person speaks again,
    // and the earcon its mark calls for.
    shown: (line, mark) => {
      said.shown(line, mark);
      const earcon = earconOf(mark);
      if (earcon) sounds.play(earcon);
    },
    woke: () => {
      sounds.play("wake");
      eye.hud.woke();
    },
  });

  const size = () => roomOf(root);
  const position = () => placeOf(root, size(), dragging ?? layout(), DEFAULT_TOP);

  let inView = true;
  let paintedOnce = false;
  const observer =
    typeof IntersectionObserver === "undefined"
      ? undefined
      : new IntersectionObserver(([entry]) => {
          inView = entry?.isIntersecting ?? true;
          wake();
        });
  observer?.observe(el);
  const frame = (now: number) => {
    const s = ctx.store.get();
    // Idle with something waiting on the person, she stands heads-up with how many (ADR 0502).
    const { state, waiting } = poseOf(ctx);
    const reduced = ctx.reduced();
    const heard = talk.update(now);
    const host = ctx.bridge.audio.levels();
    const levels = { user: louder(host.user, heard), eris: host.eris };
    const rings = voice.update(now, levels, reduced, CUES[state] ?? "none");
    if (rings.interrupted) {
      soul.stop(now);
      voice.hush(now);
      if (talk.phase === "speaking") talk.cancel();
    }
    soul.update(now);
    const saying = soul.current(now);
    const doing = doingOf(ctx, talk.phase);
    const busy = saying || doing;
    attr(el, "aria-label", labelOf(ctx, state, saying || said.kept() || doing));
    attr(el, "data-state", state);
    attr(el, "data-waiting", waiting > 0 ? String(waiting) : null);
    attr(el, "data-talk", talk.phase === "off" ? null : talk.phase);
    eye.hud.tick(talk.phase, showFollow(el, talk.followLeft(now)));
    const shown = soul.visible(now);
    const words = shown || said.kept() !== "";
    const work = { state, phase: talk.phase, words, dragging: dragging !== null };
    const helpers = moonsOf(s);
    const resting = rest.resting(
      layout() !== null,
      pill() !== null,
      atWork(work) || helpers.length > 0,
      now,
    );
    // Keep the last frame through the dock transition. Sleeping ticks are sometimes called by other shell animations.
    if (
      inView &&
      !document.hidden &&
      (!resting || !el.classList.contains("is-resting") || !paintedOnce)
    ) {
      scene.update(state, s.eris.density, rings, now, reduced, helpers);
      paintedOnce = true;
    }
    showRest(el, resting, reduced);
    const p = position();
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
    turns.card.tick();
    said.update(shown);
    // What the card keeps clear of is measured only while it shows.
    const avoid = said.el.hidden ? undefined : turns.avoid(root, resting);
    said.place({ x: p.x, y: p.y, width: BODY.width, height: BODY.height }, size(), avoid);

    // While the microphone question is open she does nothing and waits: its answer wakes her.
    const settled =
      state !== "listening" &&
      state !== "thinking" &&
      rings.mode === "idle" &&
      (talk.phase === "off" || talk.phase === "asking") &&
      !busy &&
      helpers.length === 0 &&
      !dragging &&
      !rest.waiting;
    return pace.after(now, settled, !resting && !reduced && inView && !document.hidden);
  };

  /** A word to her from her own button goes to her, whoever the talk line spoke to (`talkTo`). */
  const toHer = () => {
    if (ctx.store.get().talkTo !== null) ctx.store.set({ talkTo: null });
    talk.toggle(ctx.ticker.now());
  };
  let start = { x: 0, y: 0 };
  // Whether the press moved her: then no click after it talks to her, however late it comes
  // (issue 161).
  let moved = false;
  const offs = [
    ctx.ticker.add(frame),
    onAsking(ctx.store, () => talk.followLeft(ctx.ticker.now()) !== null && talk.cancel()),
    // What wakes her from rest: her state, a line, her place, the window's size, a pointer on her.
    ctx.store.watch((s) => s.eris, wake),
    watchWaiting(ctx, wake),
    ctx.store.watch(() => layout(), wake),
    ctx.store.watch(workingMoons, wake),
    mountFleetCard(root, ctx, el, () => ({ at: position(), size: size() })),
    watchListening(ctx, talk, wake),
    listen(document, "visibilitychange", wake),
    listen(window, "resize", wake),
    listen(el, "pointerenter", wake),
    watchCard(said.el, wake),
    defineSummon(ctx, hey.hold),
    hey.stop,
    defineStop(ctx, () => stopAll(ctx, talk, turns)),
    defineModelCommands(ctx),
    // Every theme applied: a desk.theme.* setting, a preview, a theme app installed or edited, the
    // OS's scheme. The theme system calls this after it has set the new tokens.
    ctx.runtime.themes.onChange(() => {
      scene.restyle();
      wake();
    }),
    draggable(el, {
      press: () => {
        moved = false;
      },
      start: () => {
        start = position();
        moved = true;
        wake();
      },
      move: (dx, dy) => {
        dragging = { x: start.x + dx, y: start.y + dy };
        frame(ctx.ticker.now());
      },
      end: (dx, dy) => {
        dragging = { x: start.x + dx, y: start.y + dy };
        const p = position();
        dragging = null;
        moveEris(ctx, p);
      },
      cancel: () => {
        dragging = null;
        frame(ctx.ticker.now());
      },
    }),
    // A click that was not a drag (drag.ts swallows the click after one) talks to her.
    listen(el, "click", () => {
      wake();
      if (moved) moved = false;
      else toHer();
    }),
    erisKeys(el, ctx, { talk, turns, toHer, position, wake }),
    eye.dispose,
    progress.dispose,
  ];

  return {
    say(text, words) {
      speakLine(text, words);
    },
    fail,
    setState,
    turn: (line, about) => {
      said.began();
      soul.stop(ctx.ticker.now());
      return turns.begin(line, about);
    },
    talk() {
      wake();
      talk.toggle(ctx.ticker.now());
    },
    dispose() {
      unmounted.abort();
      pace.dispose();
      observer?.disconnect();
      talk.dispose();
      sounds.dispose();
      errands.dispose();
      turns.dispose();
      for (const off of offs) off();
      el.remove();
      said.dispose();
      soul.live.remove();
    },
  };
}

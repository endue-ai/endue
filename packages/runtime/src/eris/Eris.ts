/**
 * Eris on the desk: the mesh body, the core glow, Dysnomia, her words under her (a card: soul text,
 * or a long line kept as text, said.ts), and the sound rings. Draggable anywhere (the position is
 * saved in the current mode); a click (or Enter) starts a spoken turn (talk.ts), a drag never does.
 * The visible figure turns on the shared ticker. A hidden, docked or reduced-motion figure can
 * sleep once quiet (ADR 0164). Delegated work brings her out of the talk line while its moons
 * are present and she docks again once the last one leaves (rest.ts, ADR 0254).
 */
import type { Bands, BrainTurnReason, WordTime } from "../bridge/types";
import { moveEris } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { h, listen } from "../shell/dom";
import { draggable } from "../shell/drag";
import { IDLE } from "../shell/ticker";
import { erisText } from "./copy";
import { BODY } from "./draw";
import { audioContext, openMic } from "./ear";
import { mountErrands } from "./errand";
import { offerVoice, replyVoice } from "./local-voice";
import { mindOf } from "./mind";
import { defineModelCommands } from "./model";
import { voiceIf } from "./mouth";
import { atWork, homeOf, pillOf, Rest, showRest, watchCard } from "./rest";
import { SoulText } from "./SoulText";
import { mountSaid } from "./said";
import { fleetOf } from "./satellites";
import { createScene } from "./scene";
import { type ErisState, REST_MS } from "./states";
import { defineStop, endSpoken, stopAll, watchListening } from "./stop";
import { defineSummon } from "./summon";
import { Talk } from "./talk";
import { mountTurns, type TurnHandle } from "./turn";
import { type Cue, PULSE_TO_RIM_MS, Voice } from "./voice";

const DEFAULT_TOP = 40;
const CUES: Partial<Record<ErisState, Cue>> = { listening: "listen", thinking: "think" };
const SYLLABLE_PULSE = 0.75;

/** The user's bands: the host's capture, or the turn's own ear where it is louder. */
function louder(host: Bands, heard: Bands): number[] {
  return Array.from({ length: 9 }, (_, k) => Math.max(host[k] ?? 0, heard[k] ?? 0));
}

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
    scene.body,
  );
  root.append(el, soul.live);
  // The card's changes are said where her lines are, once per change.
  const turns = mountTurns(ctx, (text) => {
    soul.live.textContent = text;
  });
  const said = mountSaid(root, ctx, soul.el, turns.card);

  const voice = new Voice();
  let dragging: { x: number; y: number } | null = null;
  const rest = new Rest();
  const pill = () => pillOf(root);
  // Since when nothing has moved her: idle, silent, settled and not dragged (`REST_MS`).
  let quiet: number | undefined;
  const wake = () => {
    quiet = undefined;
    ctx.ticker.wake();
  };

  /**
   * Her line plus her pulses (ms after the line starts); returns when the line starts. A long line
   * is kept in her card as text, any soul line scattering; a short one is soul text.
   */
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
  const talk = new Talk({
    lang: () => ctx.store.get().lang,
    openEar: async (signal) => {
      // Made inside the click, so the page lets it run once the person allows the microphone.
      const audio = audioContext();
      const granted = await ctx.bridge.perm.request("mic").catch(() => false);
      if (granted && ctx.bridge.voice)
        await offerVoice(
          ctx.bridge.voice,
          root.closest<HTMLElement>(".shell") ?? root,
          ctx.store.get().lang,
          signal,
        );
      if (!granted || signal.aborted) {
        void audio?.close();
        return "refused";
      }
      ctx.bridge.voice?.warm?.();
      return (await openMic(ctx.store.get().lang, audio, ctx.bridge.audio)) ?? "none";
    },
    // A spoken line runs the same agentic loop as a typed one, so its hand-offs are drawn too
    // (ADR 0089), and she speaks once every errand is back.
    answer: async (text) => {
      said.began();
      const turn = turns.begin(text);
      try {
        const step = (s: Parameters<typeof errands.step>[0]) => {
          errands.step(s);
          turn.step(s);
        };
        const reply = await errands.say(text, step, undefined, turn.hooks);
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
    voice: voiceIf(() => {
      const s = ctx.store.get();
      const mode = s.modes.find((m) => m.manifest.id === s.modeId) ?? s.modes[0];
      return mode?.eris.manner.voice ?? false;
    }, replyVoice(ctx.bridge.voice)),
    setState,
    hush: () => {
      const now = ctx.ticker.now();
      soul.stop(now);
      voice.hush(now);
    },
    // Hands-free use is the rail's Listening, wherever the desk can act on the computer.
    handsFree: () => (ctx.store.get().listening ? ctx.bridge.handsFree : undefined),
    // The one line a heard line ended with and its mark, kept until the person speaks again.
    shown: (line, mark) => said.shown(line, mark),
  });

  const size = () => ({
    width: root.clientWidth || window.innerWidth,
    height: root.clientHeight || window.innerHeight,
  });
  const position = () => {
    const { width: vw, height: vh } = size();
    const p =
      dragging ?? layout() ?? homeOf(root, BODY, { x: (vw - BODY.width) / 2, y: DEFAULT_TOP });
    return {
      x: Math.max(0, Math.min(p.x, vw - BODY.width)),
      y: Math.max(0, Math.min(p.y, vh - BODY.height)),
    };
  };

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
    const state = s.eris.state;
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
    const doing =
      talk.phase === "listening"
        ? ctx.tr("erisListening")
        : talk.phase === "thinking"
          ? ctx.tr("erisThinking")
          : "";
    const busy = saying || doing;
    const alert =
      state === "heads-up" || state === "oops"
        ? erisText(s.lang, state === "oops" ? "status.critical" : "status.warning")
        : "";
    const label = [alert, saying || said.kept() || doing].filter(Boolean).join(" · ");
    el.setAttribute("aria-label", label ? `${ctx.tr("erisLabel")}: ${label}` : ctx.tr("erisLabel"));
    el.dataset.state = state;
    if (talk.phase === "off") delete el.dataset.talk;
    else el.dataset.talk = talk.phase;
    const shown = soul.visible(now);
    const words = shown || said.kept() !== "";
    const work = { state, phase: talk.phase, words, dragging: dragging !== null };
    const helpers = fleetOf(s.localRuns, s.erisRuns);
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
    const still =
      state === "idle" &&
      (resting || reduced || !inView || document.hidden) &&
      rings.mode === "idle" &&
      (talk.phase === "off" || talk.phase === "asking") &&
      !busy &&
      helpers.length === 0 &&
      !dragging &&
      !rest.waiting;
    if (!still) {
      quiet = undefined;
      return;
    }
    quiet ??= now;
    return now - quiet >= REST_MS ? IDLE : undefined;
  };

  let start = { x: 0, y: 0 };
  // Whether the press moved her: then no click after it talks to her, however late it comes
  // (issue 161).
  let moved = false;
  const offs = [
    ctx.ticker.add(frame),
    // What wakes her from rest: her state, a line, her place, the window's size, a pointer on her.
    ctx.store.watch((s) => s.eris, wake),
    ctx.store.watch(() => layout(), wake),
    ctx.store.watch((s) => fleetOf(s.localRuns, s.erisRuns), wake),
    watchListening(ctx, talk, wake),
    listen(document, "visibilitychange", wake),
    listen(window, "resize", wake),
    listen(el, "pointerenter", wake),
    watchCard(said.el, wake),
    defineSummon(ctx),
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
      else talk.toggle(ctx.ticker.now());
    }),
    listen(el, "keydown", (e) => {
      wake();
      const k = e as KeyboardEvent;
      if (k.key === "Enter" || k.key === " ") {
        k.preventDefault();
        talk.toggle(ctx.ticker.now());
        return;
      }
      if (k.key === "Escape" && talk.phase !== "off") {
        k.preventDefault();
        k.stopPropagation();
        // A spoken turn she is thinking about stops in the core too, not only on screen.
        if (talk.phase === "thinking") turns.stop();
        endSpoken(ctx, talk);
        return;
      }
      const step = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[
        k.key
      ];
      if (!step) return;
      k.preventDefault();
      const p = position();
      moveEris(ctx, { x: p.x + (step[0] ?? 0), y: p.y + (step[1] ?? 0) });
    }),
  ];

  return {
    say(text, words) {
      speakLine(text, words);
    },
    fail,
    setState,
    turn: (line, about) => {
      said.began();
      return turns.begin(line, about);
    },
    talk() {
      wake();
      talk.toggle(ctx.ticker.now());
    },
    dispose() {
      observer?.disconnect();
      talk.dispose();
      errands.dispose();
      turns.dispose();
      for (const off of offs) off();
      el.remove();
      said.dispose();
      soul.live.remove();
    },
  };
}

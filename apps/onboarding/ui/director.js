// The first run's director: one timeline on the page clock, Eris's lines as soul text and in her
// voice, one question at a time, and progress kept in the core store so an interrupted first run
// picks up where it stopped. The scenes are separate modules (the person's words rising into the
// orb: rise.js); script times decide when things happen, answers only choose branches.
import { leave, REDUCED, renderLine, WISP } from "eris/soul-text.js";
import { Timeline } from "eris/timeline.js";
import { fittedTop, TOP, watchFit } from "./fit.js";
import { nextScene, RESUMABLE, RESUME_AT } from "./flow.js";
import { listen } from "./hear.js";
import { hearing, lineOf, wake } from "./line.js";
import { progressRail } from "./progress.js";
import { SAY, TIMES } from "./script.js";
import { createSound } from "./sound.js";
import { herVoice, lineTimes, MS_PER_CHAR } from "./voice-line.js";
import { spoken } from "./words.js";

export const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export const style = reduced ? REDUCED : WISP;
export const $ = (id) => document.getElementById(id);
export const FIRST_RUN = "first-run";
export const LAYOUTS = "layouts";
export const EASE = "cubic-bezier(.2,.7,.2,1)";
/** A line that gives way fades in this long, and starts this long before the line after it. */
const HURRY_MS = 240;
const HURRY_LEAD = 240;

/** An element's centre in #root's coordinates, from layout offsets (transforms do not move it). */
export function centre(el) {
  let x = el.offsetWidth / 2;
  let y = el.offsetHeight / 2;
  for (let node = el; node && node.id !== "root"; node = node.offsetParent) {
    x += node.offsetLeft;
    y += node.offsetTop;
  }
  return { x, y };
}

export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * A design system button: `primary` the one answer a question recommends, `quiet` its way out, the
 * outline otherwise (docs/design-system.md, principle 1).
 * @param {string} label
 * @param {"primary" | "quiet" | undefined} kind
 * @param {(button: HTMLButtonElement) => void} [press]
 */
export function button(label, kind, press) {
  const variant =
    kind === "primary" ? " desk-btn-primary" : kind === "quiet" ? " desk-btn-quiet" : "";
  const node = element("button", `desk-btn${variant}`, label);
  node.type = "button";
  if (press) node.addEventListener("click", () => press(node));
  return node;
}

export class Director {
  constructor(ctx, scenes) {
    this.ctx = ctx;
    this.scenes = scenes;
    this.timeline = new Timeline();
    this.voice = herVoice(ctx.commands, () => this.orb);
    window.addEventListener("pagehide", () => this.voice.cancel(), { once: true });
    this.sound = createSound(window);
    this.next = 10; // line index: seeds each line's scatter
    this.state = {
      listening: false,
      micAsked: false,
      connections: [],
      files: [],
      skipped: false,
      region: true,
    };
    this.current = null;
    this.orb = undefined;
    this.stagePose = "none";
    this.formPose = "none";
    this.stood = { scale: 1, dx: 0, dy: 0 }; // where the stage stands now (pose; rise.js reads it)
    this.nudged = false; // "Still there?" is said once per first run
    this.waiting = 0; // the question that waits for an answer
    this.lines = new Map(); // the last line said into each container
    this.asking = null; // the microphone question while it waits for the person (meet.js)
    this.choosing = null; // the card of what she switches on while it waits (meet.js)
    this.setup = null; // what the desk found here, for "Start as suggested" (setup.js)
    this.surveyed = undefined; // settles once the desk has said what is here (main.js)
    this.ear = null; // the line being listened for, while a question waits (hear.js)
    this.asleep = null; // puts the talk line back to sleep, while a question holds it awake (line.js)
    this.mark = progressRail($("progress"));
    watchFit(this);
  }

  scene(name) {
    document.documentElement.dataset.scene = name;
  }

  /** Start scene `name` at `at`: it shows and is remembered from then, and schedules its own cues. */
  go(name, at = this.timeline.time) {
    this.current = name;
    this.timeline.at(at, () => {
      this.scene(name);
      this.mark(name);
      if (RESUMABLE.includes(name)) {
        const scene = RESUME_AT[name] ?? name;
        void this.store(FIRST_RUN, { done: false, scene, ...this.state });
      }
    });
    this.scenes[name](this, at);
  }

  /** On to the scene after the current one (flow.js decides which). */
  advance(at) {
    const next = nextScene(this.current, this.state);
    if (next) this.go(next, at);
  }

  async store(key, value) {
    try {
      await this.ctx.bridge.call("store.set", { key, value });
    } catch {
      // A first run that cannot be saved still runs; it starts over next time.
    }
  }

  async load(key) {
    try {
      return (await this.ctx.bridge.call("store.get", { key })).value;
    } catch {
      return undefined;
    }
  }

  /**
   * Say a sentence from `at`: soul text in `into` (under the orb by default), the whole sentence in the
   * live region, and aloud. The line is built when it starts and removed once it has scattered.
   * Returns a handle for `drop` (`options.handle` reuses one); `handle.out` is when the line starts
   * to scatter (null: it stays). A line that starts while the one before it still scatters there,
   * or was told to leave, sends that one off a breath earlier, so two are never read on top of each
   * other (issue 161, finding 19).
   */
  say(text, at, options = {}) {
    const {
      words,
      stay = false,
      out,
      into = $("cap"),
      speak = true,
      recording = text,
      announce = true,
      who,
    } = options;
    // A recorded line lasts as long as she takes to say it (voice-line.js).
    const times = lineTimes(text, at, { words, out, stay, recording, speak });
    const line = { index: this.next++, words: times.spoken, out: times.out };
    const handle = Object.assign(options.handle ?? {}, {
      element: null,
      out: line.out,
      text,
      hurried: false,
      leaving: false,
    });
    // The line before leaves a breath ahead of this one, so two are never read on top of each other.
    const early = Math.max(this.timeline.time, at - HURRY_LEAD);
    const clear = (when) => {
      const before = this.lines.get(into);
      if (!before || before === handle || before.hurried) return;
      if (before.leaving || (before.out !== null && before.out <= at)) {
        before.hurried = true;
        this.hurry(before.element, when);
      }
    };
    if (early < at) this.timeline.at(early, () => clear(early));
    this.timeline.at(at, () => {
      clear(at);
      handle.element = renderLine(document, this.timeline, line, style);
      this.lines.set(into, handle);
      into.append(handle.element);
      if (announce) this.announce(who ? `${who}: ${text}` : text);
      // A recording moves her body once it is heard (the voice's `started`); a line with none
      // sends her voice from her core a syllable at a time, at speaking speed (ADR 0570).
      if (speak && !this.voice.speak(recording)) this.orb?.speak(text, MS_PER_CHAR);
    });
    if (line.out !== null) {
      const gone = line.out + style.jitterMs + style.outMs + 50;
      this.timeline.at(gone, () => handle.element?.remove());
    }
    return handle;
  }

  /** A line that still scatters, or was told to leave, fades up and away from where it is. */
  hurry(element, at) {
    if (!element?.isConnected) return;
    this.move(element, [{ opacity: 0, transform: "translateY(-16px)" }], at, HURRY_MS, "ease-in");
  }

  /** Let a staying line leave from `at`, then remove it. */
  drop(handle, at) {
    if (!handle) return;
    this.timeline.at(at, () => {
      handle.leaving = true;
      if (handle.element) leave(this.timeline, handle.element, at, reduced);
    });
    this.timeline.at(at + 1150, () => handle.element?.remove());
  }

  announce(text) {
    const sentence = element("p", "", text);
    $("live").append(sentence);
  }

  /** Animate `el` from `at` on the timeline and keep where it ends. */
  move(el, frames, at, duration, easing = EASE) {
    return this.timeline.add(
      el.animate(frames, {
        delay: at,
        duration: reduced ? Math.min(duration, 200) : duration,
        easing,
        fill: "forwards",
      }),
    );
  }

  /**
   * Where Eris stands: "centre"; "up", smaller and as far up as the window lets her, while the
   * browser signs in; "aside", top left. The form under her keeps its size (issue 161, finding 10).
   */
  pose(name, at) {
    const stage = $("stage");
    let to = "none";
    let stood = { scale: 1, dx: 0, dy: 0 };
    if (name === "up") {
      stood = { scale: 0.8, dx: 0, dy: 0 };
      const lift = Math.round(Math.min(96, Math.max(0, fittedTop() - TOP)));
      to = `translateY(${-lift}px) scale(${stood.scale})`;
    }
    if (name === "aside") {
      const dx = 344 - (stage.offsetLeft + stage.offsetWidth / 2);
      stood = { scale: 0.5, dx, dy: 56 - stage.offsetTop };
      to = `translate(${stood.dx}px, ${stood.dy}px) scale(${stood.scale})`;
    }
    const form = stood.scale === 1 ? "none" : `scale(${1 / stood.scale})`;
    this.move(stage, [{ transform: this.stagePose }, { transform: to }], at, 900);
    this.move($("formslot"), [{ transform: this.formPose }, { transform: form }], at, 900);
    this.stagePose = to;
    this.formPose = form;
    this.stood = stood;
  }

  /**
   * Take the answer to Eris's question in the talk line of the desk's frame (line.js, ADR 0997) and
   * call `answer(value)` on Enter. `question` is the line's handle, or a function giving the one
   * standing now. With the microphone on she listens too, and 8 s of silence bring "Still there?"
   * once per first run, after which she asks again (issue 161, finding 19). Edge choices belong to
   * the same question as the line, even when the person answers before the choices are due.
   */
  ask(at, { question, label, placeholder, answer, choices, choiceKind, heard }) {
    const current = typeof question === "function" ? question : () => question;
    const token = ++this.waiting;
    if (choices) {
      this.timeline.at(at + 600, () => {
        if (this.waiting === token) this.edge(choices, choiceKind);
      });
    }
    const lineAt = this.state.listening ? at + TIMES.formDelay : at;
    this.timeline.at(lineAt, () => {
      if (this.waiting !== token) return;
      const line = lineOf($("frame"));
      if (!line) return;
      this.asleep?.();
      this.asleep = wake(line, { label, placeholder, answer });
      if (this.state.listening) void this.hear(token, line, heard ?? ((said) => said), answer);
    });
    if (this.state.listening && !this.nudged) {
      this.timeline.at(at + TIMES.silence, () => {
        const line = lineOf($("frame"));
        if (this.waiting !== token || this.nudged || line?.input.value) return;
        this.nudged = true;
        const now = this.timeline.time;
        const asked = current();
        this.drop(asked, now);
        const still = this.say(SAY.still, now + 300);
        line?.input.focus();
        this.timeline.at(still.out + 300, () => {
          if (this.waiting !== token || current() !== asked) return;
          this.say(asked.text, this.timeline.time, { stay: true, handle: asked });
        });
      });
    }
    return token;
  }

  /** Stop waiting for the current question: the talk line goes back to sleep. */
  answered() {
    this.voice.cancel();
    this.waiting += 1;
    this.ear?.stop();
    this.ear = null;
    this.asleep?.();
    this.asleep = null;
    $("formslot").replaceChildren();
  }

  /**
   * Listen for the answer to question `token` with the Mac's own recogniser (hear.js): the words so
   * far fill the talk line as they come, her cloud carries the voice in, and the final words,
   * through `heard`, answer. A question still open after an answer (an empty one) listens again.
   * Where nothing hears words, the person types.
   */
  async hear(token, line, heard, answer) {
    if (this.ear || this.waiting !== token) return;
    const ear = await listen(this.ctx.bridge, spoken(), {
      heard: (said) => {
        if (this.waiting === token) hearing(line, said);
      },
      level: (level) => this.level(level),
      done: (said) => {
        this.ear = null;
        this.level(0);
        if (this.waiting !== token) return;
        hearing(line, "");
        const value = heard(said);
        if (!value) return void this.hear(token, line, heard, answer);
        line.input.value = value;
        answer(value);
        if (this.waiting === token) void this.hear(token, line, heard, answer);
      },
    });
    if (!ear) return;
    if (this.waiting !== token) return void ear.stop();
    this.ear = ear;
  }

  /** The person's voice comes in through her cloud: 0 is silence, 1 a near voice. */
  level(value) {
    this.orb?.hear(value);
  }

  /**
   * Buttons along the bottom edge (choices never sit in the centre). Each is the design system's
   * button of its own `kind`, else of the edge's (`chip`: an example to press, a chip). Returns them.
   */
  edge(choices, kind) {
    const buttons = choices.map(({ label, pick, pressed, kind: own }) => {
      const node =
        (own ?? kind) === "chip"
          ? Object.assign(element("button", "desk-chip", label), { type: "button" })
          : button(label, own ?? kind);
      if (pressed !== undefined) node.setAttribute("aria-pressed", String(pressed));
      node.addEventListener("click", () => pick(node));
      return node;
    });
    $("edge").replaceChildren(...buttons);
    return buttons;
  }

  finish() {
    const root = $("root");
    const fade = root.animate([{ opacity: 1 }, { opacity: 0 }], {
      delay: this.timeline.time,
      duration: reduced ? 200 : 600,
      fill: "forwards",
    });
    this.timeline.add(fade);
    this.timeline.at(this.timeline.time + 700, () => this.ctx.surface.close());
  }
}

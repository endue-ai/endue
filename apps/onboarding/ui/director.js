// The first run's director: one timeline on the page clock, Eris's lines as soul text and in her
// voice, the person's words rising into the orb, one question at a time, and progress kept in the
// core store so an interrupted first run picks up where it stopped. The scenes are separate modules;
// script times decide when things happen, answers only choose branches.
import { leave, REDUCED, renderLine, WISP, wordsFromText } from "eris/soul-text.js";
import { Timeline } from "eris/timeline.js";
import { fittedTop, orbScale, TOP, watchFit } from "./fit.js";
import { nextScene, RESUMABLE, RESUME_AT } from "./flow.js";
import { listen } from "./hear.js";
import { progressRail } from "./progress.js";
import { recordedVoice } from "./recordings.js";
import { SAY, TIMES } from "./script.js";
import { createSound } from "./sound.js";
import { language, t } from "./words.js";

export const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export const style = reduced ? REDUCED : WISP;
export const $ = (id) => document.getElementById(id);
export const FIRST_RUN = "first-run";
export const LAYOUTS = "layouts";
export const ASSETS = "../../endue.eris/ui/assets";
export const EASE = "cubic-bezier(.2,.7,.2,1)";
/** Without voice timestamps a line's words spread at about speaking speed. */
const MS_PER_CHAR = 55;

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

export class Director {
  constructor(ctx, scenes) {
    this.ctx = ctx;
    this.scenes = scenes;
    this.timeline = new Timeline();
    this.voice = recordedVoice(ctx.commands);
    window.addEventListener("pagehide", () => this.voice.cancel(), { once: true });
    this.sound = createSound(window);
    this.next = 10; // line index: seeds each line's scatter
    this.state = {
      name: null,
      listening: false,
      micAsked: false,
      connections: [],
      skipped: false,
      region: true,
    };
    this.current = null;
    this.orb = undefined;
    this.stagePose = "none";
    this.formPose = "none";
    this.nudged = false; // "Still there?" is said once per first run
    this.waiting = 0; // the question that waits for an answer
    this.lines = new Map(); // the last line said into each container
    this.asking = null; // the microphone question while it waits for the person (meet.js)
    this.ear = null; // the line being listened for, while a question waits (hear.js)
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
   * to scatter (null: it stays). A line that starts while the one before it still scatters there
   * sends that one off quickly, so two are never read on top of each other (issue 161, finding 19);
   * `overlap` lines (scene 2's, whose E.R.I.S. stays into the next) keep the prototype's timing.
   */
  say(text, at, options = {}) {
    const {
      words,
      overlap = false,
      stay = false,
      out,
      into = $("cap"),
      speak = true,
      recording = text,
      announce = true,
      who,
    } = options;
    const spoken = words ?? wordsFromText(text, at, Math.max(400, text.length * MS_PER_CHAR));
    const last = spoken[spoken.length - 1]?.at ?? at;
    const hold = 1000 + Math.min(400, text.length * 10);
    const line = { index: this.next++, words: spoken, out: stay ? null : (out ?? last + hold) };
    const handle = Object.assign(options.handle ?? {}, { element: null, out: line.out, text });
    this.timeline.at(at, () => {
      const before = this.lines.get(into);
      if (!overlap && before && before.out !== null && before.out <= at) {
        this.hurry(before.element, at);
      }
      handle.element = renderLine(document, this.timeline, line, style);
      this.lines.set(into, handle);
      into.append(handle.element);
      if (announce) this.announce(who ? `${who}: ${text}` : text);
      if (speak) this.voice.speak(recording);
    });
    if (line.out !== null) {
      const gone = line.out + style.jitterMs + style.outMs + 50;
      this.timeline.at(gone, () => handle.element?.remove());
    }
    return handle;
  }

  /** A line that still scatters fades up and away at once. */
  hurry(element, at) {
    if (!element?.isConnected) return;
    const frames = [
      { opacity: 1, transform: "none" },
      { opacity: 0, transform: "translateY(-16px)" },
    ];
    this.move(element, frames, at, 300, "ease-in");
  }

  /** Let a staying line leave from `at`, then remove it. */
  drop(handle, at) {
    if (!handle) return;
    this.timeline.at(at, () => {
      if (handle.element) leave(this.timeline, handle.element, at, reduced);
    });
    this.timeline.at(at + 1150, () => handle.element?.remove());
  }

  announce(text) {
    const sentence = element("p", "", text);
    $("live").append(sentence);
  }

  /**
   * The person's words rise from the form into the orb's empty centre and light the core, wherever
   * the fitted orb stands.
   */
  rise(text, at) {
    const rise = element("div", "user-rise", text.length > 40 ? `${text.slice(0, 37)}...` : text);
    rise.setAttribute("aria-hidden", "true");
    const scale = orbScale();
    // The core's centre is 6 px above the sphere's (soul-text.css), the words' top 20 px above that.
    const top = Math.round($("sphere").offsetTop + 194 - 6 * scale - 20);
    const from = $("formslot").offsetTop - top + 20;
    rise.style.top = `${top}px`;
    $("stage").append(rise);
    const frames = reduced
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [
          { offset: 0, opacity: 0, transform: `translateY(${from}px)` },
          { offset: 0.12, opacity: 1, transform: `translateY(${from - 12}px)` },
          {
            offset: 0.7,
            opacity: 0.9,
            filter: "blur(0px)",
            transform: `translateY(${Math.round(40 * scale)}px) scale(0.7)`,
          },
          { offset: 1, opacity: 0, filter: "blur(6px)", transform: "translateY(0px) scale(0.3)" },
        ];
    this.timeline.add(
      rise.animate(frames, {
        delay: at,
        duration: reduced ? 300 : 1400,
        easing: "cubic-bezier(.4,0,.2,1)",
        fill: "both",
      }),
    );
    this.orb.flash(at + 1250);
    this.timeline.at(at + 1500, () => rise.remove());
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
    let scale = 1;
    if (name === "up") {
      scale = 0.8;
      const lift = Math.round(Math.min(96, Math.max(0, fittedTop() - TOP)));
      to = `translateY(${-lift}px) scale(${scale})`;
    }
    if (name === "aside") {
      scale = 0.5;
      const dx = 344 - (stage.offsetLeft + stage.offsetWidth / 2);
      to = `translate(${dx}px, ${56 - stage.offsetTop}px) scale(${scale})`;
    }
    const form = scale === 1 ? "none" : `scale(${1 / scale})`;
    this.move(stage, [{ transform: this.stagePose }, { transform: to }], at, 900);
    this.move($("formslot"), [{ transform: this.formPose }, { transform: form }], at, 900);
    this.stagePose = to;
    this.formPose = form;
  }

  /**
   * Put an input under Eris's question and call `answer(value)` on Enter. `question` is the line's
   * handle, or a function giving the one standing now. While the microphone listens the input comes
   * 1.6 s later with a hint, and 8 s of silence bring "Still there?" once per first run, after
   * which she asks again (issue 161, finding 19). Edge choices belong to the same question as the
   * field, even when the person submits before the choices are due.
   */
  ask(
    at,
    { question, label, placeholder, autocomplete = "off", answer, choices, choiceClass, heard },
  ) {
    const current = typeof question === "function" ? question : () => question;
    const token = ++this.waiting;
    if (choices) {
      this.timeline.at(at + 600, () => {
        if (this.waiting === token) this.edge(choices, choiceClass);
      });
    }
    const formAt = this.state.listening ? at + TIMES.formDelay : at;
    this.timeline.at(formAt, () => {
      if (this.waiting !== token) return;
      const form = element("form", "ask-form");
      const field = element("div");
      const id = `ask-${token}`;
      const tag = element("label", "", label);
      tag.htmlFor = id;
      const input = element("input", "desk-field");
      Object.assign(input, { id, type: "text", autocomplete, maxLength: 80, placeholder });
      field.append(tag, input);
      form.append(
        field,
        Object.assign(element("button", "btn primary desk-btn desk-btn-primary", t("form.send")), {
          type: "submit",
        }),
      );
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        answer(input.value);
      });
      $("formslot").replaceChildren(form);
      if (this.state.listening) {
        const hint = element("p", "hint", t("form.hint"));
        $("formslot").append(hint);
        void this.hear(token, input, hint, heard ?? ((said) => said), answer);
      }
      input.focus();
    });
    if (this.state.listening && !this.nudged) {
      this.timeline.at(at + TIMES.silence, () => {
        const input = $("formslot").querySelector("input");
        if (this.waiting !== token || this.nudged || input?.value) return;
        this.nudged = true;
        const now = this.timeline.time;
        const asked = current();
        this.drop(asked, now);
        const still = this.say(SAY.still, now + 300);
        input?.focus();
        this.timeline.at(still.out + 300, () => {
          if (this.waiting !== token || current() !== asked) return;
          this.say(asked.text, this.timeline.time, { stay: true, handle: asked });
        });
      });
    }
    return token;
  }

  /** Stop waiting for the current question and take its input away. */
  answered() {
    this.voice.cancel();
    this.waiting += 1;
    this.ear?.stop();
    this.ear = null;
    $("formslot").replaceChildren();
  }

  /**
   * Listen for the answer to question `token` with the Mac's own recogniser (hear.js): the words so
   * far fill the field as they come, the ring around her follows the voice, and the final words,
   * through `heard` (a name out of "My name is Ada"), answer. A question still open after an answer
   * (an empty name) listens again. Where nothing hears words, the person types.
   */
  async hear(token, input, hint, heard, answer) {
    if (this.ear || this.waiting !== token) return;
    const ear = await listen(this.ctx.bridge, language(), {
      heard: (said) => {
        if (this.waiting !== token) return;
        input.value = said;
        hint.textContent = t("form.hearing");
        hint.dataset.hearing = "";
      },
      level: (level) => this.level(level),
      done: (said) => {
        this.ear = null;
        this.level(0);
        if (this.waiting !== token) return;
        delete hint.dataset.hearing;
        hint.textContent = t("form.hint");
        const value = heard(said);
        if (!value) return void this.hear(token, input, hint, heard, answer);
        input.value = value;
        answer(value);
        if (this.waiting === token) void this.hear(token, input, hint, heard, answer);
      },
    });
    if (!ear) return;
    if (this.waiting !== token) return void ear.stop();
    this.ear = ear;
  }

  /** The ring around her follows the person's voice: 0 is silence, 1 a near voice. */
  level(value) {
    const ring = $("ring");
    if (!ring) return;
    const sphere = $("sphere");
    ring.style.top = sphere.style.marginTop || "0px";
    ring.style.scale = sphere.style.scale || "1";
    ring.style.setProperty("--level", value.toFixed(3));
  }

  /** Buttons along the bottom edge (choices never sit in the centre). Returns them. */
  edge(choices, className = "btn") {
    const buttons = choices.map(({ label, pick, pressed }) => {
      const quiet = className.includes("quiet") ? "desk-btn-quiet" : "";
      const button = element("button", `desk-btn ${quiet} ${className}`, label);
      button.type = "button";
      if (pressed !== undefined) button.setAttribute("aria-pressed", String(pressed));
      button.addEventListener("click", () => pick(button));
      return button;
    });
    $("edge").replaceChildren(...buttons);
    return buttons;
  }

  /** Reconnect once. Choosing a local action aborts both the notice and the pending network action. */
  waitForConnection(text, resume) {
    const wait = new AbortController();
    const notice = this.say(text, this.timeline.time, { stay: true });
    wait.signal.addEventListener("abort", () => this.drop(notice, this.timeline.time), {
      once: true,
    });
    window.addEventListener(
      "online",
      () => {
        wait.abort();
        resume();
      },
      { once: true, signal: wait.signal },
    );
    return wait;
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

// Eris's island over other apps (ADR 0604, ADR 0832, ADR 0846): a small window of the desk hung
// from the top of the display, in the strip of the menu bar. At rest it is the simplest thing: she
// herself, drawn as the desk's talk line draws her, what goes on now in a few words while anything
// does, a small microphone while Listening is on, and a dot for each agent at work and for the
// questions that wait, with the middle left empty for a notch. Folded so, Listening on or off
// (ADR 0968), it comes down under the pointer with more: her name and that a press on her opens the
// desk, how many work and how many wait, a row for each thing that goes on, whether Listening hears
// (`hud-rest.js`), and the button that brings out the field to type her a line in (`hud-field.js`).
// Her turn takes the same place: what she hears, with bars while her ear is open, what she did with
// the number to say set apart, the choices of a numbered list, how far along her task is (ADR 0670),
// the follow-up window's time running out, her promises' timers counted down each second with the
// card of one told while her voice was held (ADR 0650), how many of her teaching marks stay with
// Clear (ADR 0787), her work in an app behind the person's with its window's picture (ADR 0830),
// and live subtitles while they run (ADR 0850, `hud-subtitles.js`); her answer to a line typed
// here is shown whole. A question of its own kind says what it is about, and counts down in its
// place (ADR 0951, `hud-ask.js`). The desk hands it what to show with `deskHud.show(view)`. The page has no
// bridge: what it asks goes to the desk as one of the shell's `hud_*` commands. It tells the shell
// how wide and how tall it is and how long it takes to get there, and the shell hangs a window of
// that size from the top; nothing moves it. A press on her opens the desk from where she is drawn
// (`hud_open`).
import { countdownOf, drawFacts } from "./hud-ask.js";
import { drawChoices, offers } from "./hud-choices.js";
import { footOf, talkField } from "./hud-field.js";
import { inTurn, liveOf, liveStrip } from "./hud-live.js";
import { drawMarkdown } from "./hud-markdown.js";
import { mountReply } from "./hud-reply.js";
import { drawEar, drawWork, listensDown, nowLine } from "./hud-rest.js";
import { showDots, tint, whole } from "./hud-side.js";
import { growing, sizeOf } from "./hud-size.js";
import { drawSubtitles } from "./hud-subtitles.js";
import { timerList } from "./hud-timers.js";
import { erisOrb } from "./vendor/figure.js";

export { nativeSend, wordsOf } from "./hud-desk.js";
export { DOTS } from "./hud-side.js";
export { LIVE, OPEN, REST, SAYING } from "./hud-size.js";
export { leftText, lineParts } from "./hud-text.js";

/**
 * @typedef {{ text: string, percent?: number }} Progress
 * @typedef {{ label: string, at: number, length: number }} Timer
 * @typedef {{ text: string, picture?: string }} Behind
 * @typedef {{ working?: number, waiting?: number, gold?: string, deep?: string }} Side
 * @typedef {{ notch?: number, strip?: number, keys?: string }} Top
 * @typedef {import("./hud-subtitles.js").Subtitles} Subtitles
 * @typedef {{ ring: string, heard: string, line: string, follow: number, choices: string[], lang: string, progress?: Progress, behind?: Behind, timers?: Timer[], marks?: number, rest?: boolean, detail?: string, side?: Side, top?: Top, subtitles?: Subtitles, work?: import("./hud-rest.js").Work[], more?: number, ear?: string, typed?: boolean, answers?: import("./hud-reply.js").Answers, state?: string, facts?: import("./hud-ask.js").Fact[], countdown?: import("./hud-ask.js").Countdown, theirs?: boolean }} View
 * @typedef {(id: string, params?: Record<string, string | number>) => string} Say
 * @typedef {{ t: Say, load(language: string): Promise<void>, language(): string }} Words
 * @typedef {(cmd: string, args?: Record<string, unknown>) => void} Send
 */

const RINGS = [
  "listening",
  "thinking",
  "speaking",
  "done",
  "working",
  "asking",
  "problem",
  "timer",
  "due",
  "marks",
  "subtitles",
  "rest",
];
/** How long after the pointer left the island goes back up. */
export const LEAVE_MS = 400;

/**
 * Draw the island in `doc` and answer `deskHud.show(view)`; what the person does goes through
 * `send`.
 * @param {Document} doc
 * @param {Send} send
 * @param {Words} words
 * @param {{ frame?: (run: () => void) => void, now?: () => number, every?: (ms: number, run: () => void) => () => void, after?: (ms: number, run: () => void) => () => void, orb?: (doc: Document) => Element }} [options]
 *   when to measure (next frame), the clock, the timer that counts timers down, the one that
 *   takes the island back up, and her drawing
 */
export function mountHud(doc, send, words, options = {}) {
  const frame = options.frame ?? ((run) => void requestAnimationFrame(() => run()));
  const now = options.now ?? (() => Date.now());
  const every =
    options.every ??
    ((ms, run) => {
      const id = setInterval(run, ms);
      return () => clearInterval(id);
    });
  const after =
    options.after ??
    ((ms, run) => {
      const id = setTimeout(run, ms);
      return () => clearTimeout(id);
    });
  const pick = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const root = pick("hud");
  const open = pick("hud-open");
  const orb = pick("hud-orb");
  const name = pick("hud-name");
  const state = pick("hud-state");
  const agents = pick("hud-agents");
  const dots = pick("hud-dots");
  const answers = pick("hud-answers");
  const close = pick("hud-close");
  const body = pick("hud-body");
  const standing = pick("hud-standing");
  const standingLine = pick("hud-standing-line");
  const detail = pick("hud-detail");
  const said = pick("hud-said");
  const wave = pick("hud-wave");
  const heard = pick("hud-heard");
  const line = pick("hud-line");
  const choices = pick("hud-choices");
  const reply = mountReply(doc, send, words.t("hud.reply"));
  const subtitles = pick("hud-subtitles");
  const progress = pick("hud-progress");
  const progressText = pick("hud-progress-text");
  const bar = /** @type {HTMLProgressElement} */ (pick("hud-progress-bar"));
  const behind = pick("hud-behind");
  const behindText = pick("hud-behind-text");
  const picture = /** @type {HTMLImageElement} */ (pick("hud-behind-picture"));
  const marks = pick("hud-marks");
  const unmark = pick("hud-unmark");
  const going = pick("hud-now");
  const work = pick("hud-work");
  const listen = pick("hud-listen");
  const ear = { mark: pick("hud-ear"), line: pick("hud-ear-line"), button: listen };
  const live = {
    box: pick("hud-live"),
    what: pick("hud-live-what"),
    since: pick("hud-live-since"),
  };
  const showLive = liveStrip({ ...live, busy: pick("hud-busy") }, words.t, now, every);
  orb.replaceChildren((options.orb ?? erisOrb)(doc));
  /** @type {View | null} */
  let view = null;
  /** Her last answer to a line typed here, kept while something holds the island down.
   *  @type {View | null} */
  let answered = null;
  const typed = talkField(root, footOf(pick), send, () => {
    answered = null;
  });
  const showCountdown = countdownOf(pick("hud-countdown"), words.t, now, every);
  const showTimers = timerList(doc, pick("hud-timers"), words.t, now, every);
  /** Something holds the island down: the page's pointer, the keyboard, the shell's look. */
  let over = false;
  const held = { pointer: false, focus: false, shell: false };
  /** @type {(() => void) | null} */
  let leaving = null;
  // Nothing holds it any more, and no wait is left over.
  const letGo = () => {
    leaving?.();
    leaving = null;
    over = false;
    typed.up();
    Object.assign(held, { pointer: false, focus: false, shell: false });
  };

  let height = 0;
  let width = 0;
  let wanted = 0;
  let follow = 0;
  // How wide and how tall it is now, said to the shell when either changed.
  const measure = () => {
    const tall = root.offsetHeight;
    if (tall <= 0 || (tall === height && wanted === width)) return;
    height = tall;
    width = wanted;
    const ms = growing(root);
    send("hud_size", { height: tall, width: wanted, ...(ms > 0 ? { ms } : {}) });
  };

  const showFollow = (/** @type {number} */ ms) => {
    if (ms === follow) return;
    follow = ms;
    delete root.dataset.follow;
    root.style.removeProperty("--hud-follow");
    if (ms <= 0) return;
    // Started again from full: a new window counts down from its own length.
    void root.offsetWidth;
    root.style.setProperty("--hud-follow", `${ms}ms`);
    root.dataset.follow = "on";
  };

  const draw = () => {
    doc.title = words.t("hud.window");
    doc.documentElement.lang = words.language();
    close.setAttribute("aria-label", words.t("hud.close"));
    close.title = words.t("hud.close");
    open.setAttribute("aria-label", words.t("hud.open"));
    open.title = words.t("hud.open");
    // Nothing to show: the field lets go first, since what is hidden has no focus to leave.
    if (!view) typed.type(false);
    root.hidden = !view;
    if (!view) {
      // Hidden, the pointer leaves without a word: it starts at rest the next time.
      letGo();
      answered = null;
      showFollow(0);
      showTimers([]);
      showLive(null, false);
      showCountdown(undefined, false);
      reply(undefined, false);
      drawSubtitles(doc, subtitles, undefined, words.t);
      return;
    }
    const ring = RINGS.includes(view.ring) ? view.ring : "done";
    root.dataset.ring = ring;
    // At rest it is the simplest island; under the pointer, and through her turn, it comes down,
    // but for what stays in the strip while she thinks or works (`hud-live.js`).
    const rest = view.rest === true;
    // While Listening is on her whole turn stays down, so that the island keeps one shape while the
    // person speaks and she thinks (`listensDown`); at rest it folds. It stays down while her
    // question waits for a press (`hud-reply.js`), or for one of its own answers (`offers`,
    // ADR 0966).
    const asks = Boolean(view.answers) || offers(view);
    const stays = listensDown(view) || asks;
    const inStrip = !stays && liveOf(view, over);
    const down = !inStrip && (!rest || over || stays);
    root.toggleAttribute("data-rest", rest);
    root.toggleAttribute("data-open", down);
    root.toggleAttribute("data-live", inStrip);
    const says = down || inStrip ? "" : nowLine(view);
    going.textContent = says;
    going.hidden = !says;
    const { wide, notch, strip } = sizeOf(view.top, down, says !== "", inStrip);
    root.toggleAttribute("data-notch", notch > 0);
    // Wider, its edge goes out as the shell's does, a little past and back (`eris_hud/shape.rs`).
    if (wide !== wanted) root.toggleAttribute("data-grow", wide > wanted);
    root.style.setProperty("--hud-wide", `${wide}px`);
    root.style.setProperty("--hud-notch", `${notch}px`);
    root.style.setProperty("--hud-strip", `${strip}px`);
    tint(root, view.side);
    const working = whole(view.side?.working);
    const waiting = whole(view.side?.waiting);
    showDots(doc, dots, working, waiting);
    name.textContent = words.t("hud.name");
    name.hidden = !down;
    const app = ring === "subtitles" ? view.subtitles?.app : undefined;
    const named = app ? words.t("hud.subtitlesOf", { app }) : words.t(`hud.${ring}`);
    state.textContent = view.state || (rest ? words.t("hud.rest") : named);
    drawSubtitles(doc, subtitles, view.subtitles, words.t);
    state.hidden = !down;
    agents.textContent = words.t("hud.agents", { count: working });
    agents.hidden = !(down && rest && working > 0);
    answers.textContent = words.t("hud.answers", { count: waiting });
    answers.hidden = !(down && waiting > 0);
    close.hidden = rest || inStrip;
    body.hidden = !down;
    // How she stands, when there is more to say than that she rests.
    // A question of its own kind, one a yes answers and a press left to the person ask no number to
    // be said.
    const { code } = view.answers ?? {};
    const read = view.state || view.theirs || (view.answers && !code) ? "" : ring;
    drawMarkdown(doc, standingLine, rest ? view.line : "", read, false, code);
    detail.textContent = rest ? (view.detail ?? "") : "";
    detail.hidden = !detail.textContent;
    drawWork(doc, work, view, words.t);
    // The rows say more than the sentence that names who works; one that waits says what rows do not.
    standing.hidden = !(rest && ring !== "rest" && view.line && (ring === "asking" || work.hidden));
    drawEar(ear, view, down, words.t);
    // Her answer to a typed line is shown whole, and kept while something holds the island down.
    const answer = view.typed ? view : rest && ring !== "asking" ? answered : null;
    // It takes the next line, but for one that leaves a press to the person.
    const takes = rest || (view.typed === true && !view.theirs);
    typed.draw({ takes, answer: Boolean(answer), keys: view.top?.keys }, words.t);
    heard.textContent = view.heard;
    heard.hidden = !view.heard;
    root.toggleAttribute("data-typed", Boolean(answer));
    root.toggleAttribute("data-theirs", view.theirs === true);
    root.toggleAttribute("data-asks", asks);
    const told = rest ? (answer?.line ?? "") : view.line;
    // Her words as they read: bullets, bold and code drawn, not their marks (`hud-markdown.js`).
    drawMarkdown(doc, line, told, read, Boolean(answer), code);
    line.hidden = !line.textContent;
    wave.hidden = ring !== "listening";
    said.hidden = !down || (wave.hidden && heard.hidden && line.hidden);
    const far = view.progress;
    progress.hidden = !far?.text;
    progressText.textContent = far?.text ?? "";
    bar.hidden = typeof far?.percent !== "number";
    if (typeof far?.percent === "number") bar.value = far.percent;
    bar.setAttribute("aria-label", words.t("hud.progress"));
    const back = view.behind;
    behind.hidden = !back?.text;
    behindText.textContent = back?.text ?? "";
    picture.hidden = !back?.picture;
    // A new picture only: the same one set again would flash.
    if (back?.picture && picture.getAttribute("src") !== back.picture) picture.src = back.picture;
    if (!back?.picture) picture.removeAttribute("src");
    picture.alt = words.t("hud.behind.picture");
    drawChoices(doc, choices, view.choices, words.t);
    drawFacts(doc, pick("hud-facts"), view.facts, send);
    // While she hears, a word stops what counts down; else its button does.
    const hears = view.ear === "hearing";
    const counting = Boolean(view.countdown);
    showCountdown(view.countdown, hears);
    reply(counting && hears ? undefined : view.answers, down, counting);
    showTimers(view.timers ?? []);
    const kept = view.marks ?? 0;
    marks.hidden = kept === 0;
    const label = marks.querySelector(".label");
    if (label) label.textContent = words.t("hud.marksCount", { count: kept });
    unmark.textContent = words.t("hud.unmark");
    showFollow(view.follow);
    showLive(view, inStrip);
    inTurn(body);
    wanted = wide;
    frame(measure);
  };

  close.addEventListener("click", () => {
    view = null;
    draw();
    send("hud_close");
  });
  unmark.addEventListener("click", () => send("hud_unmark"));
  // A press on her opens the desk from where she is drawn, in this window's own points.
  open.addEventListener("click", () => {
    const box = orb.getBoundingClientRect();
    if (box.width > 0 && box.height > 0)
      send("hud_open", { x: box.left + box.width / 2, y: box.top + box.height / 2 });
    else send("hud_open");
  });
  listen.addEventListener("click", () => send("hud_listen"));
  choices.addEventListener("click", (event) => {
    const button = /** @type {HTMLElement | null} */ (event.target)?.closest?.("button");
    const n = Number(button?.dataset.n);
    if (n > 0) send("hud_pick", { n });
  });

  // Under the pointer, or with the keyboard on it, the island comes down; it goes back up a
  // moment after nothing holds it, so that crossing its edge does not make it flicker. The
  // pointer is heard twice: by the page itself, and by the shell's own look at where it is
  // (`deskHud.over`), since the engine does not pass every pointer on to a window that is not in
  // front. Either one holds the island down.
  const hold = (/** @type {"pointer" | "focus" | "shell"} */ by, /** @type {boolean} */ on) => {
    held[by] = on;
    if (held.pointer || held.focus || held.shell) {
      leaving?.();
      leaving = null;
      if (over) return;
      over = true;
      draw();
    } else if (over && !leaving) {
      leaving = after(LEAVE_MS, () => {
        leaving = null;
        over = false;
        answered = null;
        typed.up();
        draw();
      });
    }
  };
  root.addEventListener("pointerenter", () => hold("pointer", true));
  root.addEventListener("pointerleave", () => hold("pointer", false));
  root.addEventListener("focusin", () => hold("focus", true));
  root.addEventListener("focusout", () => hold("focus", false));
  // Hidden under the pointer (a press on her brought the desk forward): no leave ever comes, so
  // it rests now, and says its size at once, since no frame runs while it is hidden.
  doc.addEventListener("visibilitychange", () => {
    if (!doc.hidden || !over) return;
    letGo();
    draw();
    measure();
  });

  draw();
  send("hud_ready");
  return {
    /** What to show; null hides it. */
    show(/** @type {View | null} */ next) {
      if (view?.typed && over && next?.rest) answered = view;
      else if (next && !next.rest) answered = null;
      view = next;
      draw();
      if (next?.lang && next.lang !== words.language())
        void words.load(next.lang).then(draw, () => {});
    },
    /** The shell saw the pointer come onto the island, or leave it. */
    over(/** @type {boolean} */ on) {
      hold("shell", on === true);
    },
    /** The shell took the keys for the island's field, or gave them back. */
    type(/** @type {boolean} */ on) {
      hold("focus", on === true);
      typed.type(on === true, draw);
    },
    get view() {
      return view;
    },
  };
}

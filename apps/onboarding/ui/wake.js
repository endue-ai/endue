// Her name, learned in the first run (ADR 0810). With "Start as suggested" keeping her name on, she
// asks for it three times; each saying is heard on the desk's own ear and given to its wake engine
// (`desk.setup.learn`, ADR 0503), and a dot fills for each. A saying she does not hear is asked for
// again; after two in a row, or on Later, she goes on: with none heard, Listening asks for her name
// again once it comes on at the first run's end; with one or two, her name wakes her from those, and
// Settings › Eris voice teaches it again. Her lines here are not recorded yet: her caption alone says
// them.
import { t } from "./words.js";

// Its own small helpers, so the steps below load without a page (director.js reads the window).
const $ = (id) => document.getElementById(id);
function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export const LEARN = "desk.setup.learn";
/** The sayings her name is learned from (the desk's `SAYINGS`). */
export const SAYINGS = 3;
/** Sayings not heard in a row before she leaves it for later. */
export const MISSES = 2;

/**
 * Where learning stands after the desk's answer to one saying (null: the desk cannot learn it). No
 * DOM, so vitest can test it.
 * @param {{ learned: number, misses: number }} at
 * @param {{ heard: boolean, sayings?: number } | null} answer
 */
export function afterSaying(at, answer) {
  if (!answer) return { learned: at.learned, misses: at.misses, done: true, learnedAll: false };
  if (answer.heard) {
    const learned = Math.min(SAYINGS, answer.sayings ?? at.learned + 1);
    return { learned, misses: 0, done: learned >= SAYINGS, learnedAll: learned >= SAYINGS };
  }
  const misses = at.misses + 1;
  return { learned: at.learned, misses, done: misses >= MISSES, learnedAll: false };
}

/** Her line as the scene ends, by the sayings learned. */
export function lineAfter(learned) {
  if (learned >= SAYINGS) return "wake.done";
  return learned > 0 ? "wake.some" : "wake.later";
}

/** Scene 4b: three sayings of her name, then on. */
export function hey(d, at) {
  const ask = d.say(t("wake.ask"), at, { stay: true, speak: false });
  const dots = element("ol", "wake-dots");
  dots.setAttribute("aria-label", t("wake.label"));
  const marks = Array.from({ length: SAYINGS }, () => element("li", "dot"));
  dots.append(...marks);
  const hint = element("p", "hint", t("wake.hint"));
  hint.setAttribute("role", "status");
  let state = { learned: 0, misses: 0 };
  let ended = false;

  const end = () => {
    if (ended) return;
    ended = true;
    $("edge").replaceChildren();
    $("formslot").replaceChildren();
    d.state.heyLearned = state.learned >= SAYINGS;
    const now = d.timeline.time;
    d.drop(ask, now);
    const line = d.say(t(lineAfter(state.learned)), now + 300, { speak: false });
    d.advance(line.out + 300);
  };

  const listen = async () => {
    if (ended || d.current !== "hey") return;
    let answer = null;
    try {
      answer = await d.ctx.commands.run(LEARN);
    } catch {
      answer = null;
    }
    if (ended) return;
    const heard = Boolean(answer?.heard);
    state = afterSaying(state, answer);
    marks.forEach((mark, i) => {
      mark.toggleAttribute("data-done", i < state.learned);
    });
    if (state.done) return end();
    hint.textContent = heard ? t("wake.heard", { n: state.learned }) : t("wake.missed");
    void listen();
  };

  d.timeline.at(at + 600, () => {
    if (d.current !== "hey") return;
    $("formslot").replaceChildren(dots, hint);
    const [later] = d.edge([{ label: t("wake.skip"), pick: () => end() }]);
    later.classList.add("quiet", "desk-btn-quiet");
    void listen();
  });
}

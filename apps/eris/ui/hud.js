// Eris's HUD over other apps (ADR 0604): a small window of the desk that shows what her spoken turn
// does while the person works elsewhere. Her ring (listening, thinking, speaking, done, waiting, a
// problem), the words heard so far, the result line with the number to say set apart, the choices
// of a numbered list, how far along her task is while she thinks (ADR 0670), the follow-up
// window's time running out, her promises' timers counted down each second with the card of
// one told while her voice was held (ADR 0650), how many of her teaching marks stay on the
// screen with Clear (ADR 0787), and her work in an app behind the person's with a picture of its
// window while it is covered (ADR 0830). The desk hands it what to show
// with `deskHud.show(view)`. The page has no bridge: what it asks goes to the desk as one of the
// shell's `hud_*` commands. It moves its own window when dragged, since a window without a frame
// has nothing to drag by; a double-click puts it back at the top centre. At rest it is her island
// (ADR 0832): a capsule just as wide as the desk's one sentence for how she stands (she rests, who
// works and how much of that has ended, whose question waits), which the page tells the shell so
// that the window is no wider; a press on it opens the desk from where it stands (`hud_open`), as
// does Open endue, which only assistive technology finds.

/**
 * @typedef {{ text: string, percent?: number }} Progress
 * @typedef {{ label: string, at: number, length: number }} Timer
 * @typedef {{ text: string, picture?: string }} Behind
 * @typedef {{ ring: string, heard: string, line: string, follow: number, choices: string[], lang: string, progress?: Progress, behind?: Behind, timers?: Timer[], marks?: number, rest?: boolean, detail?: string, waiting?: number }} View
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
  "rest",
];
/** A press becomes a drag once the pointer moved this far, in CSS pixels. */
const SLOP = 4;
/** The number said to confirm an act (ADR 0444): two or three digits. */
const CODE = /\d{2,3}/g;

/**
 * The line in parts, the number to say set apart while it waits for one.
 * @param {string} line
 * @param {string} ring
 * @returns {Array<{ text: string, code: boolean }>}
 */
export function lineParts(line, ring) {
  if (ring !== "asking") return [{ text: line, code: false }];
  /** @type {Array<{ text: string, code: boolean }>} */
  const parts = [];
  let at = 0;
  for (const match of line.matchAll(CODE)) {
    const index = match.index ?? 0;
    if (index > at) parts.push({ text: line.slice(at, index), code: false });
    parts.push({ text: match[0], code: true });
    at = index + match[0].length;
  }
  if (at < line.length || parts.length === 0) parts.push({ text: line.slice(at), code: false });
  return parts;
}

/**
 * The time left on a timer as a clock reads it: 4:05, 1:02:09; never below 0:00.
 * @param {number} ms
 * @returns {string}
 */
export function leftText(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/**
 * Draw the HUD in `doc` and answer `deskHud.show(view)`; what the person does goes through `send`.
 * @param {Document} doc
 * @param {Send} send
 * @param {Words} words
 * @param {{ frame?: (run: () => void) => void, now?: () => number, every?: (ms: number, run: () => void) => () => void }} [options]
 *   when to measure and move (next frame), the clock and the timer that counts timers down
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
  const pick = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const root = pick("hud");
  const state = pick("hud-state");
  const detail = pick("hud-detail");
  const heard = pick("hud-heard");
  const line = pick("hud-line");
  const close = pick("hud-close");
  const open = pick("hud-open");
  const choices = pick("hud-choices");
  const progress = pick("hud-progress");
  const progressText = pick("hud-progress-text");
  const bar = /** @type {HTMLProgressElement} */ (pick("hud-progress-bar"));
  const behind = pick("hud-behind");
  const behindText = pick("hud-behind-text");
  const picture = /** @type {HTMLImageElement} */ (pick("hud-behind-picture"));
  const timers = pick("hud-timers");
  const marks = pick("hud-marks");
  const unmark = pick("hud-unmark");
  /** @type {View | null} */
  let view = null;
  /** @type {(() => void) | null} */
  let ticking = null;

  // Each timer's name and time left, counted down each second while any runs.
  const count = () => {
    const list = view?.timers ?? [];
    for (const [i, item] of [...timers.children].entries()) {
      const left = item.querySelector(".left");
      const timer = list[i];
      if (left && timer) left.textContent = leftText(timer.at - now());
    }
  };
  const showTimers = (/** @type {Timer[]} */ list) => {
    timers.replaceChildren(
      ...list.map((timer) => {
        const item = doc.createElement("li");
        const label = doc.createElement("span");
        label.className = "label";
        label.textContent = timer.label;
        const left = doc.createElement("span");
        left.className = "left";
        item.append(label, left);
        return item;
      }),
    );
    timers.hidden = list.length === 0;
    timers.setAttribute("aria-label", words.t("hud.timers"));
    count();
    if (list.length > 0 && !ticking) ticking = every(1000, count);
    else if (list.length === 0 && ticking) {
      ticking();
      ticking = null;
    }
  };
  let height = 0;
  let width = 0;
  let follow = 0;
  // How wide the island is by itself, whatever the window's width is now.
  const natural = () => {
    root.toggleAttribute("data-measure", true);
    const wide = Math.ceil(root.getBoundingClientRect().width);
    root.toggleAttribute("data-measure", false);
    return wide;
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
    root.title = words.t("hud.move");
    root.hidden = !view;
    if (!view) {
      showFollow(0);
      showTimers([]);
      return;
    }
    const ring = RINGS.includes(view.ring) ? view.ring : "done";
    root.dataset.ring = ring;
    // At rest she is an island: the desk's one sentence for how she stands, with what goes
    // after it, and a press on it opens the desk (ADR 0832).
    const rest = view.rest === true;
    root.toggleAttribute("data-rest", rest);
    if (rest) root.title = words.t("hud.restHint");
    close.hidden = rest;
    open.hidden = !rest;
    open.textContent = words.t("hud.open");
    state.textContent = rest ? view.line : words.t(`hud.${ring}`);
    detail.textContent = rest ? (view.detail ?? "") : "";
    detail.hidden = !detail.textContent;
    heard.textContent = view.heard;
    heard.hidden = !view.heard;
    const said = rest ? "" : view.line;
    line.replaceChildren(
      ...lineParts(said, ring).map((part) => {
        if (!part.code) return doc.createTextNode(part.text);
        const code = doc.createElement("b");
        code.className = "code";
        code.textContent = part.text;
        return code;
      }),
    );
    line.hidden = !said;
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
    choices.replaceChildren(
      ...view.choices.map((choice, i) => {
        const button = doc.createElement("button");
        button.className = "desk-btn";
        button.type = "button";
        button.dataset.n = String(i + 1);
        const n = doc.createElement("span");
        n.className = "n";
        n.textContent = String(i + 1);
        button.append(n, choice);
        const item = doc.createElement("li");
        item.append(button);
        return item;
      }),
    );
    choices.hidden = view.choices.length === 0;
    choices.setAttribute("aria-label", words.t("hud.choices"));
    showTimers(view.timers ?? []);
    const kept = view.marks ?? 0;
    marks.hidden = kept === 0;
    const label = marks.querySelector(".label");
    if (label) label.textContent = words.t("hud.marksCount", { count: kept });
    unmark.textContent = words.t("hud.unmark");
    showFollow(view.follow);
    frame(() => {
      const now = root.offsetHeight;
      // Her island says its own width; her turn takes the window's full width.
      const wide = rest ? natural() : 0;
      if (now > 0 && (now !== height || wide !== width)) {
        height = now;
        width = wide;
        send("hud_size", wide > 0 ? { height: now, width: wide } : { height: now });
      }
    });
  };

  close.addEventListener("click", () => {
    view = null;
    draw();
    send("hud_close");
  });
  unmark.addEventListener("click", () => send("hud_unmark"));
  open.addEventListener("click", () => send("hud_open"));
  choices.addEventListener("click", (event) => {
    const button = /** @type {HTMLElement | null} */ (event.target)?.closest?.("button");
    const n = Number(button?.dataset.n);
    if (n > 0) send("hud_pick", { n });
  });

  // The drag: where in the window it was pressed, and the window's place as the pointer moves.
  /** @type {{ x: number, y: number, sx: number, sy: number, moving: boolean } | null} */
  let press = null;
  /** @type {{ x: number, y: number } | null} */
  let at = null;
  let queued = false;
  const placeOf = (/** @type {MouseEvent} */ e) =>
    press ? { x: e.screenX - press.x, y: e.screenY - press.y } : null;
  root.addEventListener("pointerdown", (e) => {
    const target = /** @type {HTMLElement | null} */ (e.target);
    if (e.button !== 0 || target?.closest?.("button")) return;
    press = { x: e.clientX, y: e.clientY, sx: e.screenX, sy: e.screenY, moving: false };
    const id = /** @type {PointerEvent} */ (e).pointerId;
    if (id !== undefined) root.setPointerCapture?.(id);
  });
  root.addEventListener("pointermove", (e) => {
    if (!press) return;
    if (!press.moving && Math.hypot(e.screenX - press.sx, e.screenY - press.sy) < SLOP) return;
    press.moving = true;
    at = placeOf(e);
    if (queued) return;
    queued = true;
    frame(() => {
      queued = false;
      if (press?.moving && at) send("hud_move", at);
    });
  });
  const letGo = (/** @type {MouseEvent} */ e) => {
    const end = press?.moving ? placeOf(e) : null;
    // A press on her at rest that never became a drag opens the desk.
    const pressed = press !== null && !press.moving && e.type === "pointerup";
    press = null;
    at = null;
    if (end) send("hud_drop", end);
    else if (pressed && view?.rest) send("hud_open");
  };
  root.addEventListener("pointerup", letGo);
  root.addEventListener("pointercancel", letGo);
  root.addEventListener("dblclick", (e) => {
    const target = /** @type {HTMLElement | null} */ (e.target);
    // At rest the first press already opened the desk: the second moves nothing.
    if (!view?.rest && !target?.closest?.("button")) send("hud_reset");
  });

  draw();
  send("hud_ready");
  return {
    /** What to show; null hides it. */
    show(/** @type {View | null} */ next) {
      view = next;
      draw();
      if (next?.lang && next.lang !== words.language())
        void words.load(next.lang).then(draw, () => {});
    },
    get view() {
      return view;
    },
  };
}

/**
 * The desk's side: each command goes as a call the shell answers for the HUD's window alone.
 * @param {Window & { __deskNative?: { send(text: string): void } }} win
 * @returns {Send}
 */
export function nativeSend(win) {
  let id = 0;
  return (cmd, args = {}) => win.__deskNative?.send(JSON.stringify({ id: ++id, cmd, args }));
}

/**
 * The HUD's words: the app's catalogs beside the page (`../messages`), in the language its URL
 * names (`?lang=`), else English. The page has no bridge, so it reads them itself.
 * @param {{ search: string }} where `window.location`
 * @returns {Promise<Words>}
 */
export async function wordsOf(where) {
  /** @type {Record<string, Record<string, any>>} */
  const catalogs = {};
  const load = async (/** @type {string} */ language) => {
    for (const name of new Set(["en", language]))
      if (!catalogs[name])
        catalogs[name] = await fetch(`../messages/${name}.json`)
          .then((r) => r.json())
          .catch(() => ({}));
  };
  let language = new URLSearchParams(where.search).get("lang") || "en";
  await load(language);
  return {
    load: async (next) => {
      await load(next);
      language = next;
    },
    language: () => language,
    t: (id, params = {}) => {
      const from = catalogs[language]?.[id] === undefined ? "en" : language;
      const message = String(catalogs[from]?.[id] ?? id);
      return message.replace(/\{(\w+)\}/g, (_, key) => String(params[key] ?? ""));
    },
  };
}

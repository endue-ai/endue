// A question of its own kind on Eris's island (`hud.js`, ADR 0951): what it is about, each thing
// by name on the left and its value on the right, and the seconds of what goes ahead unless the
// person stops it, counted down with a bar that fills. The desk hands both over in the view. A value
// that opens the rest of it (a call she made, in words, ADR 0966) is a press that brings the desk.

/**
 * @typedef {{ label: string, value?: string, open?: boolean }} Fact
 * @typedef {(cmd: string, args?: Record<string, unknown>) => void} Send
 * @typedef {{ at: number, length: number }} Countdown
 * @typedef {(id: string, params?: Record<string, string | number>) => string} Say
 */

/** As many things as the island lists. */
export const FACTS = 4;
/** The bar's last second is as good as the end: the count never says 0 while it still runs. */
const LEAST = 1;

/**
 * Draw what the question is about into `list`; none hides it.
 * @param {Document} doc
 * @param {HTMLElement} list
 * @param {Fact[] | undefined} facts
 * @param {Send} send
 */
export function drawFacts(doc, list, facts, send) {
  const rows = (Array.isArray(facts) ? facts : []).filter((fact) => fact?.label).slice(0, FACTS);
  list.replaceChildren(
    ...rows.map((fact, i) => {
      const item = doc.createElement("li");
      const label = doc.createElement("span");
      label.className = "label";
      label.textContent = fact.label;
      item.append(label);
      if (fact.value) {
        const value = doc.createElement(fact.open ? "button" : "b");
        value.className = "value";
        value.textContent = fact.value;
        item.append(value);
        // What it opens is made ready first, then the desk comes.
        value.addEventListener("click", () => {
          if (!fact.open) return;
          send("hud_pick", { n: i + 1 });
          send("hud_open");
        });
      }
      return item;
    }),
  );
  list.hidden = rows.length === 0;
}

/**
 * Draws a countdown in `box`: the seconds left in words, and a bar that fills until they are over,
 * from where it stands when it is first drawn; none hides it and stops the count.
 * @param {HTMLElement} box holding `.label` and `.bar i`
 * @param {Say} t
 * @param {() => number} now
 * @param {(ms: number, run: () => void) => () => void} every
 * @returns {(countdown: Countdown | undefined, hears: boolean) => void} `hears`, whether a word
 *   said to her stops it: only then the island says so
 */
export function countdownOf(box, t, now, every) {
  const label = /** @type {HTMLElement} */ (box.querySelector(".label"));
  const bar = /** @type {HTMLElement} */ (box.querySelector(".bar i"));
  /** @type {Countdown | undefined} */
  let shown;
  let hearing = false;
  /** @type {(() => void) | null} */
  let ticking = null;
  const count = () => {
    if (!shown) return;
    const seconds = Math.max(LEAST, Math.ceil((shown.at - now()) / 1000));
    label.textContent = t(hearing ? "hud.sending.say" : "hud.sending", { seconds });
  };
  return (countdown, hears) => {
    const valid = countdown && countdown.length > 0 && Number.isFinite(countdown.at);
    const next = valid ? countdown : undefined;
    hearing = hears;
    box.hidden = !next;
    if (!next) {
      ticking?.();
      ticking = null;
      shown = undefined;
      return;
    }
    if (shown?.at !== next.at) {
      shown = next;
      const gone = Math.min(1, Math.max(0, 1 - (next.at - now()) / next.length));
      box.style.setProperty("--hud-gone", gone.toFixed(3));
      box.style.setProperty("--hud-left", `${Math.max(0, next.at - now())}ms`);
      // Started again: a new count fills its own bar.
      bar.style.animation = "none";
      void bar.offsetWidth;
      bar.style.removeProperty("animation");
    }
    count();
    ticking ??= every(100, count);
  };
}

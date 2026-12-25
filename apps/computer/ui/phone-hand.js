// What Eris does on the person's iPhone (ADR 0954), one step at a time: open an app, press words,
// scroll, type. A step waits for what it presses to stand still where it is, looks further down for
// words the screen does not show, and hands a press that is only the person's back to them.
import { find, icon, said } from "./phone-screen.js";

/** @typedef {import("./phone-screen.js").Words} Words */
/** @typedef {import("./phone-screen.js").Point} Point */
/** @typedef {import("./phone-ways.js").Step} Step */
/** @typedef {{ missing: string } | { person: string }} Left what kept a step from being taken */

/** How often she scrolls on for words that are not on the screen, and by how many lines. */
const FURTHER = { times: 3, lines: 12 };
/** How long a scrolled screen may take to show them, in milliseconds. */
const SCROLLED = 600;
/** A place moved when it is another one of these many points. */
const FINE = 4;

/**
 * Do what an act does; a press that is only the person's ends the steps instead of failing the call.
 * @param {() => Promise<unknown>} act
 * @returns {Promise<Left | undefined>}
 */
async function persons(act) {
  try {
    await act();
    return undefined;
  } catch (error) {
    const { code, message } = /** @type {any} */ (error);
    if (code === "permission_denied" && /the person's/.test(String(message)))
      return { person: String(message) };
    throw error;
  }
}

/**
 * @param {{ act: (method: string, params: Record<string, unknown>) => Promise<unknown>,
 *   screen: ReturnType<typeof import("./phone-screen.js").createScreen>, middle: Point,
 *   point: (step: Step) => Promise<Point> }} on `act` is hers, for the request; `point` the place a
 *   step names on the newest picture
 */
export function createHand({ act, screen, middle, point }) {
  const press = (/** @type {Point} */ { x, y }) => act("computer.input.click", { x, y, count: 1 });
  const keys = (/** @type {string} */ chord) => act("computer.input.keys", { keys: [chord] });
  const type = (/** @type {string} */ text) => act("computer.input.type", { text, paste: true });
  const scroll = (/** @type {number} */ dy) =>
    act("computer.input.scroll", { at: middle, dx: 0, dy });

  /** Press the words `wanted`, scrolled to where the screen does not show them. */
  const tap = async (/** @type {string} */ wanted, /** @type {number | undefined} */ nth) => {
    const place = (/** @type {Words} */ words) => {
      const at = find(words.lines, wanted, nth)?.at;
      return at && `${Math.round(at.x / FINE)},${Math.round(at.y / FINE)}`;
    };
    let seen = await screen.until(place);
    for (let n = 0; !seen.there && n < FURTHER.times; n += 1) {
      const before = said(seen.words);
      await scroll(FURTHER.lines);
      if (said(await screen.changed(before)) === before) break;
      seen = await screen.until(place, SCROLLED);
    }
    const found = find(seen.words.lines, wanted, nth);
    return found ? persons(() => press(found.at)) : { missing: wanted };
  };

  return {
    /** Open the app called `name`: by its icon where the Home Screen shows it, else by Spotlight. */
    async into(/** @type {string} */ name, /** @type {Words} */ words) {
      const at = icon(words.lines, name);
      if (at) await press(at);
      else {
        await keys("cmd+3");
        await screen.changed(said(words));
        await type(name);
        const { words: found, there } = await screen.until((w) =>
          find(w.lines, name) ? said(w) : undefined,
        );
        if (!there) {
          const near = found.lines.slice(0, 12).map((line) => line.text);
          throw new Error(`The phone has no app called ${name}. It shows: ${near.join(", ")}`);
        }
        await keys("return");
      }
      await screen.changed(said(words));
      return (await screen.until(said)).words;
    },

    /** Take one step; what kept it from being taken, if anything. @returns {Promise<Left | undefined>} */
    async take(/** @type {Step} */ step) {
      if (step.tap !== undefined)
        return tap(String(step.tap), /** @type {number | undefined} */ (step.nth));
      if (step.type !== undefined) return persons(() => type(String(step.type)));
      if (step.scroll !== undefined)
        return persons(() => scroll(step.scroll === "up" ? -FURTHER.lines : FURTHER.lines));
      if (step.press !== undefined)
        return persons(() => keys(step.press === "home" ? "cmd+1" : "return"));
      const at = await point(step);
      return persons(() => press(at));
    },
  };
}

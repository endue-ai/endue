// Finds what each of several steps means in the window they are in (ADR 0976), read anew before each. What
// is called just so is taken at once; for the rest the decision model picks one of the window's controls
// where it is sure (`computer.choose`, ADR 0971). A step after another waits for what it needs to show.
import { apart, aroundOf, called, linesOf, oneOf, thingsIn } from "./called.js";
import { watching } from "./settled.js";
import { standsNow } from "./stands.js";
import { windowRoot } from "./where.js";

/** @typedef {import("./looking.js").Desk} Desk */
/** @typedef {import("./views.js").Invocation} Invocation */
/** @typedef {import("./called.js").Thing} Thing */
/** @typedef {{ pid: number, app?: any, nodes: any[], truncated: boolean }} Tree */
/**
 * @typedef {{ words: string, was?: import("./stands.js").Was, field: boolean }} Wanted
 *   what a step calls it, or what its number stood for; `field` where it writes
 */
/** @typedef {Thing & { element: { pid: number, path: number[], role: string } }} Found */

/** How much of a window is read: what a look reads, and more where that did not reach what is meant. */
const TREE = { depth: 20, nodes: 300 };
const DEEP = { depth: 40, nodes: 1500 };
/** How long a step waits for what it needs, in milliseconds: in all, and while nothing moves: the first
 *  one, and one after an act that may have opened something. How often it looks. */
const WAIT = { all: 6000, first: 600, after: 2500, every: 150 };
/** How long the window is still after the last step, and how long that is waited for. */
const REST = { still: 300, all: 2000 };
/** The longest words asked about, and the most controls. */
const ASKED = { words: 200, controls: 480 };
/** The most of several things of one name that are told apart. */
const TOLD = 5;

/** What a step needs is not there, or is there more than once: nothing was sent. */
export class Missing extends Error {}

/** The numbers in what something says, and what says how far something has got. */
const NUMBER = /\p{Nd}+/gu;
const FAR = /[%％]/;
const TELLS_FAR = /indicator$/i;

/** Puts 0 for each number in a text that a step's `words` do not say. A clock or a price runs on in a
 *  window that else stands still, and what it shows is all the same to a step that names no number. */
const unnumbered = (/** @type {string} */ words) => {
  const said = new Set(words.match(NUMBER));
  return (/** @type {string} */ text) =>
    text.replace(NUMBER, (number) => (said.has(number) ? number : "0"));
};

/** What everything in a window says to a step of these `words`, to tell whether it is still the same. A
 *  number counts where it says how far something has got: that is worth waiting for. */
const looksOf = (/** @type {Tree} */ { pid, nodes }, words = "") => {
  const plainly = unnumbered(words);
  const says = (/** @type {any} */ e) =>
    [e.title, e.description, e.value].map((text) =>
      !text || TELLS_FAR.test(e.role) || FAR.test(text) ? text : plainly(text),
    );
  return JSON.stringify([
    pid,
    nodes.map((e) => [e.path, e.role, ...says(e), e.enabled, e.checked]),
  ]);
};

/** What a window is called: in a browser, the name of its page. @param {Tree} tree */
const titleOf = ({ nodes }) => nodes.find((e) => /window$/i.test(e.role))?.title;

/** Why a step found nothing to act on. */
function why(
  /** @type {Wanted} */ { words, was, field },
  /** @type {Thing[]} */ found,
  /** @type {any[]} */ nodes,
) {
  const name = words || (was?.thing.label ?? "");
  if (found.length) {
    const by = found.map((thing) => apart(thing, found, nodes)).filter(Boolean);
    const which = by.length ? ` (${by.slice(0, TOLD).join("; ")})` : "";
    return `${found.length} things here are called “${name}”${which}: say which by its number n.`;
  }
  const off = nodes.filter((e) => !e.enabled).map((e) => ({ ...e, enabled: true, number: 1 }));
  if (called(thingsIn(off), name).length) return `“${name}” is there, and greyed out.`;
  if (was)
    return `What that number stood for${name && `, “${name}”,`} cannot be told here any more.`;
  return `No ${field ? "field" : "control"} here is called “${name}”.`;
}

/**
 * @param {Desk & { pause: (ms: number) => Promise<unknown> }} desk
 * @param {Invocation} invocation
 */
export function createFinder({ see, tell, view, named, now = Date.now, pause }, invocation) {
  const { seen } = view(invocation);
  const told = tell(invocation);
  /** The app the steps are in, by what names it; without one, that in front. @type {string | undefined} */
  let inApp;
  /** The window as it was read, while no act since moved anything in it. @type {Tree | undefined} */
  let kept;
  /** Whether nothing at all was done since. */
  let fresh = false;
  /** What the windows say meanwhile; whether an act was done, and whether the last one stands still. */
  const watch = watching();
  let [acted, still] = [false, false];
  let size = TREE;
  /** Whether a step may have moved things about since the last look. */
  let moved = false;
  /** Whether the decision model is asked: no more once the desk says that it does not. */
  let asks = true;
  /** What the window showed when the step before changed nothing the desk saw: while it still does, the
   *  next one goes by a name alone. @type {{ looks: string, size: object } | undefined} */
  let vain;

  const app = async () => (inApp === undefined ? undefined : named(inApp));

  const read = async () => {
    const its = await app();
    const root = its && !its.active ? { root: await windowRoot(see, its.pid) } : {};
    const tree = await told("computer.ax.tree", { ...root, ...size });
    seen.keep(tree.pid, tree.nodes, true);
    [kept, fresh] = [{ ...tree, app: tree.app ?? its }, true];
    watch.saw(tree.nodes, acted);
    return /** @type {Tree} */ (kept);
  };

  /** What `wanted` may mean in `tree`, and what it calls there. */
  const meant = (/** @type {Wanted} */ wanted, /** @type {Tree} */ { pid, nodes }) => {
    const { words, was, field } = wanted;
    const things = thingsIn(nodes).filter(({ e }) => !field || e.field);
    if (!was) return { things, found: oneOf(called(things, words), nodes) };
    return { things, found: was.pid === pid ? standsNow(was, things, nodes, moved) : [] };
  };

  /** The control the decision model is sure `words` mean; it is asked nothing that is in `before`. */
  const chosen = async (
    /** @type {string} */ words,
    /** @type {Thing[]} */ things,
    /** @type {Tree} */ tree,
    /** @type {Set<string>} */ before,
  ) => {
    const asked = things
      .filter(({ control, row, label }) => (control || row) && label)
      .slice(0, ASKED.controls);
    const around = aroundOf(tree.app, tree.nodes);
    const controls = linesOf(asked, tree.nodes);
    const question = unnumbered(words)(JSON.stringify([around, controls]));
    if (!asked.length || before.has(question)) return undefined;
    before.add(question);
    const step = [...words].slice(0, ASKED.words).join("");
    const answer = await told("computer.choose", { step, around, controls }).catch(() => ({
      why: "off",
    }));
    if (answer.why === "off") asks = false;
    return answer.chosen === undefined ? undefined : asked[answer.chosen];
  };

  const foundIn = (/** @type {Tree} */ { pid }, /** @type {Thing} */ thing) => ({
    ...thing,
    element: { pid, path: thing.e.path, role: thing.e.role },
  });

  return {
    app,

    /** Whether what the steps did stands as it is, `tree` being the window at rest after them. */
    settled: (/** @type {Tree} */ { nodes }) => still && watch.settled(nodes),

    /** The steps from here on are in the app `wanted`. */
    goTo(/** @type {string} */ wanted) {
      [inApp, kept, size] = [wanted, undefined, TREE];
    },

    /** A step came to `outcome`. One into a `field` moves nothing: the next is found as it was read. */
    came(/** @type {string | undefined} */ outcome, /** @type {boolean} */ field) {
      const same = outcome === "same" || outcome === "unsure";
      vain = same && !field && kept ? { looks: looksOf(kept), size } : undefined;
      [fresh, acted] = [false, true];
      if (field) return;
      moved = true;
      kept = undefined;
    },

    /**
     * What a step means, once it is there; `after` another step, which may have opened something.
     * @param {Wanted} wanted
     * @param {boolean} after
     * @returns {Promise<Found>}
     */
    async find(wanted, after) {
      if (kept) {
        const { found } = meant(wanted, kept);
        if (found.length === 1) return foundIn(kept, /** @type {Thing} */ (found[0]));
      }
      const start = now();
      let [last, since, tried] = ["", start, ""];
      /** @type {Set<string>} */
      const before = new Set();
      for (;;) {
        const tree = await read();
        const { things, found } = meant(wanted, tree);
        if (found.length === 1) return foundIn(tree, /** @type {Thing} */ (found[0]));
        const looks = looksOf(tree, wanted.words);
        if (vain?.size === size && vain.looks !== looksOf(tree)) vain = undefined;
        if (!found.length && tree.truncated && size === TREE) {
          size = DEEP;
          continue;
        }
        const still = looks === last;
        if (!still) [last, since] = [looks, now()];
        const may = asks && !vain && !wanted.was && !found.length && tried !== looks;
        if (may && (still || !after)) {
          tried = looks;
          const one = await chosen(wanted.words, things, tree, before);
          if (one) return foundIn(tree, one);
        }
        const waited = now() - since >= (after ? WAIT.after : WAIT.first);
        if (waited || now() - start >= WAIT.all || (still && found.length))
          throw new Missing(why(wanted, found, tree.nodes));
        await pause(WAIT.every);
      }
    },

    /** Wait until the window is called something else than now: a browser that was just handed a page
     *  still shows the one before it, and then an empty tab. */
    async turned() {
      const start = now();
      acted = true;
      const first = titleOf(await read());
      do await pause(WAIT.every);
      while (titleOf(await read()) === first && now() - start < WAIT.after);
    },

    /** The window as it is once it stands still, as far as a look reads it. */
    async rest() {
      if (kept && fresh && size === TREE) return kept;
      size = TREE;
      const start = now();
      let [last, since] = ["", start];
      for (;;) {
        const tree = await read();
        const looks = looksOf(tree);
        if (looks !== last) [last, since] = [looks, now()];
        still = now() - since >= REST.still;
        if (still || now() - start >= REST.all) return tree;
        await pause(WAIT.every);
      }
    },
  };
}

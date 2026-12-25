// The person's iPhone through iPhone Mirroring (ADR 0954): one tool opens it and an app on it, takes
// steps by the words on its screen without a model in between, and tells what the screen says then.
// A way that worked is kept for the next time. Paying, ordering, passcodes and Face ID are the
// person's: the core refuses such a press, and what is ready is handed to them.
import { createHand } from "./phone-hand.js";
import { connected, createScreen, MIRROR, said } from "./phone-screen.js";
import { createWays } from "./phone-ways.js";
import { centre } from "./pictures.js";
import { frontOf } from "./where.js";

/** @typedef {import("./acting.js").Act} Act */
/** @typedef {import("./looking.js").Desk} Desk */
/** @typedef {import("./views.js").Invocation} Invocation */
/** @typedef {import("./phone-screen.js").Words} Words */
/** @typedef {import("./phone-ways.js").Step} Step */
/**
 * @typedef {{ settings: import("./phone-ways.js").Settings,
 *   t(key: string, vars?: Record<string, string>): string,
 *   call(command: string, args: object): Promise<unknown>, now?: () => number,
 *   pause?: (ms: number) => Promise<unknown> }} Around `t` says it in the desk's language, `call`
 *   runs a command of the desk's own
 */
/**
 * What a request has going on the phone: the app it opened, the steps it took there, and the app the
 * person had in front as it began.
 * @typedef {{ app?: string, steps: Step[], front?: any }} Going
 */

/** The desk's own commands: what she does now, in words, and an order to follow. */
const PROGRESS = "desk.eris.progress";
const ORDER = "desk.eris.phone-order";
/** How long a window of the mirror, and the phone in it, may take to come, in milliseconds. */
const COMES = { window: 10_000, phone: 15_000, every: 200 };
/** The smallest window that shows a phone, in points. */
const PHONE = { width: 200, height: 300 };
/** The most lines told, the most steps of one call and the most requests kept. */
const MOST = { lines: 80, steps: 20, going: 8 };

const SILENT = "The phone's screen says nothing. See it with endue.computer.look.";

/**
 * @param {Act} act
 * @param {Desk} desk
 * @param {Around} around
 */
export function phoneTools(act, desk, { settings, t, call, pause = sleep }) {
  const { see, tell, view, running, now = Date.now } = desk;
  const ways = createWays(settings);
  /** By request. @type {Map<string, Going>} */
  const going = new Map();

  const mirror = async () => (await running()).find((app) => app.bundleId === MIRROR);

  /** The window that shows the phone, once it is there. */
  const shown = async () => {
    const start = now();
    for (;;) {
      const app = await mirror();
      const { windows } = await see("computer.windows");
      const large = windows.filter(
        (/** @type {any} */ { bounds: b }) => b.width >= PHONE.width && b.height >= PHONE.height,
      );
      const window = app && frontOf(large, app.pid);
      if (window) return { app, window };
      if (now() - start > COMES.window) throw new Error("iPhone Mirroring showed no window.");
      await pause(COMES.every);
    }
  };

  /** What the request of `invocation` has going. */
  const begun = async (/** @type {string} */ key) => {
    const before = going.get(key);
    if (before) return before;
    const front = (await running()).find((app) => app.active && app.bundleId !== MIRROR);
    const mine = /** @type {Going} */ ({ steps: [], front });
    going.set(key, mine);
    for (const old of going.keys()) if (going.size > MOST.going) going.delete(old);
    return mine;
  };

  /** Give the front back to the app the person had there: it undoes hers, and is no act of its own. */
  const giveBack = async (/** @type {any} */ front) => {
    if (front) await act("computer.apps.activate", { pid: front.pid }, undefined).catch(() => {});
  };

  return {
    async phone(/** @type {Record<string, any>} */ args, /** @type {Invocation} */ invocation) {
      const key = invocation?.turn ?? invocation?.caller ?? "desk";
      const mine = await begun(key);
      const says = (/** @type {string} */ step) => {
        if (invocation) void call(PROGRESS, { step }).catch(() => {});
      };
      const hers = (/** @type {string} */ method, /** @type {Record<string, unknown>} */ params) =>
        act(method, params, invocation);

      const running = await mirror();
      if (!running?.active) says(t("phone.opening"));
      if (!running) await hers("computer.apps.launch", { bundleId: MIRROR });
      else if (!running.active) await hers("computer.apps.activate", { pid: running.pid });
      const { app, window } = await shown();
      const target = { window: window.id };
      const read = () => tell(invocation)("computer.screen.text", { target });
      const screen = createScreen({ read, now, pause });
      const { pictures } = view(invocation);
      const point = (/** @type {Step} */ step) => pictures.point(step);
      const hand = createHand({ act: hers, screen, middle: centre(window.bounds), point });

      let { words } = await screen.until((w) => (connected(w) ? said(w) : undefined), COMES.phone);
      const wanted = args.app === undefined ? undefined : String(args.app).trim();
      if (wanted) {
        says(t("phone.finding", { app: wanted }));
        words = await hand.into(wanted, words);
        Object.assign(mine, { app: wanted, steps: [] });
      }

      const steps = /** @type {Step[]} */ (args.steps ?? []).slice(0, MOST.steps);
      let left;
      let taken = 0;
      for (const step of steps) {
        left = await hand.take(step);
        if (left) break;
        taken += 1;
        mine.steps.push(step);
        words = await screen.changed(said(words));
      }
      if (steps.length) ({ words } = await screen.until(said));

      // The rest is the person's, or all of it is done: their app has the front again.
      const goal = args.for === undefined ? undefined : String(args.for).trim();
      const over = !(left && "missing" in left) && (goal !== undefined || left !== undefined);
      if (over) {
        if (goal && mine.app) await ways.keep({ app: mine.app, for: goal, steps: mine.steps });
        if (args.order) await call(ORDER, { about: String(args.order) }).catch(() => {});
        await giveBack(mine.front);
        going.delete(key);
      }

      const picture = pictures.add({ bounds: words.bounds, target });
      const place = await pictures.places();
      const known = wanted && !steps.length ? await ways.of(wanted) : [];
      return {
        about: `picture ${picture}, the iPhone${mine.app ? `, ${mine.app}` : ""}`,
        app: { name: app.name, bundleId: MIRROR, pid: app.pid },
        ...(steps.length ? { taken } : {}),
        ...(left ?? {}),
        ...(known.length ? { known } : {}),
        lines: words.lines.slice(0, MOST.lines).map(({ text, frame }) => {
          const at = place(frame);
          return { text, ...(at ? { at } : {}) };
        }),
        screen: { picture, window: window.id },
        ...(words.lines.length ? {} : { note: SILENT }),
      };
    },
  };
}

const sleep = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms));

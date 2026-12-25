// What she saw last (ADR 0897): every element a look or a find told her of, by its app and its place
// in the app's tree. When she names one again, the reference carries what it was: its name, and where
// it was when nothing else tells it apart, so an act never reaches another control that moved into
// its place. The numbers on her last picture lead to the same references (ADR 0898).
import { nameOf, refOf } from "./outline.js";
import { centre, holds } from "./pictures.js";

/** @typedef {import("./pictures.js").Rect} Rect */
/** @typedef {import("./pictures.js").Point} Point */
/** @typedef {{ checked?: "on" | "off" | "mixed", expanded?: boolean }} State */
/** @typedef {{ pid: number, path: number[], role?: string, title?: string, frame?: Rect } & State} Ref */
/**
 * @typedef {{ role: string, title?: string, frame?: Rect, alone: boolean, field: boolean,
 *   does: string[], state: State }} Kept
 */

/** The most elements kept, the ones told of longest ago dropped first. */
const KEPT = 3000;
/** The most controls that get a number on a picture (as many as opensky draws). */
const NUMBERED = 48;
/** The largest number drawn: two digits still leave a small button readable. */
const LARGEST = 99;
/** The numbers of what is only in the list (ADR 0973): never drawn, so they may be longer. */
const LISTED = { first: 100, last: 999 };
/** What can be done to an element itself, by name: what its app offers, and a press where the core
 * counts it among what a person presses. */
const doesOf = (/** @type {any} */ e) => [
  ...(e.actions ?? []).map((/** @type {string} */ a) => a.replace(/^AX|-/g, "").toLowerCase()),
  ...(e.number !== undefined || e.field ? ["press"] : []),
];
/** Whether an element is on and whether it is open, as far as it says: a press turns them. */
const stateOf = (/** @type {any} */ e) => ({
  ...(e.checked === undefined ? {} : { checked: e.checked }),
  ...(e.expanded === undefined ? {} : { expanded: e.expanded }),
});

/** How near a place has to be to an element's middle to be meant for it, in points. */
const NEAR = 3;

const keyOf = (/** @type {number} */ pid, /** @type {number[]} */ path) =>
  `${pid}:${path.join("/")}`;

/**
 * @param {{ kept: Iterable<[string, Kept]>, numbers: Iterable<[number, string]>, last: number,
 *   listed: number }} [before]
 *   what the asker saw in the request before
 */
export function createSeen(before) {
  /** @type {Map<string, Kept>} */
  const kept = new Map(before?.kept);
  /** The number of each control on the last picture. @type {Map<number, string>} */
  let numbers = new Map(before?.numbers);
  let last = before?.last ?? 0;
  let listed = before?.listed ?? LISTED.first - 1;
  /** The app and the elements of the last look. @type {{ pid: number, elements: any[] }} */
  let looked = { pid: 0, elements: [] };
  /** The element a click by its place was refused at. */
  let doubted = "";
  /** The field she pressed last, until she looks again. @type {string | undefined} */
  let field;

  /** @param {string} key @returns {Ref} */
  const reference = (key) => {
    const [pid, path] = key.split(":");
    const { role, title, frame, alone, state } = /** @type {Kept} */ (kept.get(key));
    return {
      pid: Number(pid),
      path: path ? path.split("/").map(Number) : [],
      role,
      ...(title ? { title } : {}),
      // Its name alone tells it: a page that scrolled meanwhile is no reason to stop.
      ...(frame && !alone ? { frame } : {}),
      // One switched meanwhile would be switched back.
      ...state,
    };
  };

  /** What an element was, for the core to compare with what is there now. */
  const saw = (/** @type {string} */ key) => {
    const { role, title } = /** @type {Kept} */ (kept.get(key));
    return { role, ...(title ? { title } : {}) };
  };

  return {
    state: () => ({ kept: kept.entries(), numbers: numbers.entries(), last, listed }),

    /**
     * She was told of `elements` of app `pid`: by a look (`whole`), or by a find.
     * @param {number} pid
     * @param {any[]} elements
     * @param {boolean} [whole]
     */
    keep(pid, elements, whole = false) {
      field = undefined;
      const says = (/** @type {any} */ e) => `${e.role}\n${nameOf(e) ?? ""}`;
      /** @type {Map<string, number>} */
      const alike = new Map();
      for (const e of elements) alike.set(says(e), (alike.get(says(e)) ?? 0) + 1);
      for (const e of elements) {
        const [key, title] = [keyOf(pid, e.path), nameOf(e)];
        kept.delete(key);
        kept.set(key, {
          role: e.role,
          ...(title ? { title } : {}),
          ...(e.frame ? { frame: e.frame } : {}),
          alone: title !== undefined && alike.get(says(e)) === 1,
          field: e.field === true,
          does: doesOf(e),
          state: stateOf(e),
        });
      }
      if (whole) looked = { pid, elements };
      for (const old of kept.keys()) if (kept.size > KEPT) kept.delete(old);
    },

    /**
     * Number what a person could press of `elements` (the core counts those in reading order): what
     * to draw on a picture of `area`, and each one's number by its path. Those whose middle is not
     * inside it, those past what a picture holds, and all of them without an `area` are numbered for
     * the list alone. Both go on from the last look's, so one she still remembers from there leads
     * nowhere else.
     * @param {number} pid
     * @param {any[]} elements
     * @param {Rect} [area]
     */
    number(pid, elements, area) {
      const pressed = elements
        .filter((e) => e.number && e.frame)
        .sort((a, b) => a.number - b.number);
      const drawn = new Set(
        pressed.filter((e) => area && holds(area, centre(e.frame))).slice(0, NUMBERED),
      );
      if (last + drawn.size > LARGEST) last = 0;
      if (listed + pressed.length - drawn.size > LISTED.last) listed = LISTED.first - 1;
      numbers = new Map();
      /** @type {Map<string, number>} */
      const by = new Map();
      for (const e of pressed) {
        const n = drawn.has(e) ? ++last : ++listed;
        numbers.set(n, keyOf(pid, e.path));
        by.set(e.path.join("/"), n);
      }
      const marks = [...drawn].map((e) => ({ n: by.get(e.path.join("/")), frame: e.frame }));
      return { marks, by };
    },

    /**
     * The element an agent names: by its number on the last picture (`n`), or by the reference look
     * or find gave (`element`), with what it was when she was told of it.
     * @param {Record<string, unknown>} args
     * @returns {Ref}
     */
    ref(args) {
      if (args.n !== undefined) {
        const key = numbers.get(Number(args.n));
        if (!key) throw new Error(`There is no ${args.n} in the last look. Look again.`);
        return reference(key);
      }
      const given = refOf(args.element);
      const key = keyOf(given.pid, given.path);
      const was = kept.get(key);
      // A role she gives herself is held to as she gave it.
      if (!was || (given.role && given.role !== was.role)) return given;
      return reference(key);
    },

    /**
     * Whether `action` is done to the element itself, with nobody's pointer: a row that offers no
     * press, and a control with no menu of its own, are clicked where they are.
     * @param {Ref} ref
     * @param {"press" | "show-menu"} action
     */
    itself(ref, action) {
      const was = kept.get(keyOf(ref.pid, ref.path));
      if (!was?.frame) return true;
      const ways = action === "press" ? ["press", "pick"] : ["showmenu"];
      return ways.some((way) => was.does.includes(way));
    },

    /**
     * Where an element was, and what it was there: for an act that goes to its place on the screen.
     * @param {Ref} ref
     */
    place(ref) {
      const key = keyOf(ref.pid, ref.path);
      const frame = kept.get(key)?.frame;
      if (!frame)
        throw new Error(
          "That element has no place on the screen: look at it first, or press it plainly.",
        );
      return { frame, seen: saw(key) };
    },

    /**
     * What she means by a point: the element whose middle it is, as a look told it. A point she read
     * off the picture means whatever she sees there, which no list tells.
     * @param {Point} at
     */
    at(at) {
      const meant = looked.elements.find((e) => {
        const middle = e.frame && centre(e.frame);
        return middle && Math.abs(middle.x - at.x) <= NEAR && Math.abs(middle.y - at.y) <= NEAR;
      });
      if (!meant) return undefined;
      const ref = { pid: looked.pid, path: meant.path };
      const key = keyOf(ref.pid, ref.path);
      return key === doubted ? { ref } : { ref, seen: saw(key) };
    },

    /** The app of the last look, and all she was told of it. */
    last: () => looked,

    /** The app of the last look and its elements whose middle is inside `area`. */
    inside(/** @type {Rect} */ area) {
      const { pid, elements } = looked;
      return { pid, elements: elements.filter((e) => e.frame && holds(area, centre(e.frame))) };
    },

    /**
     * What is at `ref`'s place is not what the look told, says the core. It is asked once: when she
     * looked again and still means it, what she sees counts (some apps answer another control at a
     * point than their tree has there).
     */
    doubt(/** @type {Ref} */ ref) {
      doubted = keyOf(ref.pid, ref.path);
    },

    /** Her act left the element `ref` names on or off, open or closed: she is told so. */
    became(/** @type {Ref} */ ref, /** @type {any} */ element) {
      const was = kept.get(keyOf(ref.pid, ref.path));
      if (was && element) was.state = stateOf(element);
    },

    /**
     * She pressed what `ref` names, and `element` is what it is now: the field her typing is meant
     * for, when it is one.
     * @param {Ref | undefined} ref
     * @param {any} [element]
     */
    pressed(ref, element) {
      const key = ref && keyOf(ref.pid, ref.path);
      field = key && kept.get(key)?.field ? key : undefined;
      if (ref && element) this.became(ref, element);
    },

    /** The field her typing is meant for, with its app. */
    typing() {
      if (!field) return undefined;
      return { pid: reference(field).pid, seen: saw(field), frame: kept.get(field)?.frame };
    },
  };
}

/** @typedef {ReturnType<typeof createSeen>} Seen */

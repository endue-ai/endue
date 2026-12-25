// The tools that act (ADR 0123): press, type, press keys, scroll, move and drag, and what a control
// can do besides being pressed. Each names its control by its number on the picture, by the
// reference look or find gave, or by its place on the picture (ADR 0898), and says what was there,
// so the core stops an act whose control, field or window is another one now (ADR 0897). Each
// answers where in the app's window it was (`focus.js`, ADR 0792). Keys may name the app they are for,
// which comes forward first (`forward.js`, ADR 0985); a scroll turns in it where it stands (`wheel.js`).
import { gaveFront } from "./behind.js";
import { done } from "./done.js";
import { shownIn, spotAt } from "./focus.js";
import { forwarding } from "./forward.js";
import { nameOf } from "./outline.js";
import { centre } from "./pictures.js";
import { wheel } from "./wheel.js";

/** @typedef {import("./looking.js").Desk} Desk */
/** @typedef {import("./looking.js").Args} Args */
/** @typedef {import("./views.js").Invocation} Invocation */
/** @typedef {import("./pictures.js").Point} Point */
/** @typedef {import("./seen.js").Ref} Ref */
/** @typedef {(method: string, params: Record<string, unknown>, invocation: any) => Promise<any>} Act */
/** @typedef {{ role?: string, title?: string, window?: number }} Saw what was seen at a place */
/** @typedef {{ at: Point, ref?: Ref, seen?: Saw }} Spot */

const names = (/** @type {any} */ raw) => raw?.n !== undefined || raw?.element !== undefined;

/** What she says it costs where no word on the control does: it only adds a card (ADR 0896). */
const costs = (/** @type {Args} */ args) => (args.costs ? { costs: String(args.costs) } : {});

/**
 * The chords she asked for, one or a list. A list a model wrote out as text (`"[\"cmd+t\"]"`) is
 * read as the list: the schema takes text as well, so the desk leaves it as it came, and no chord
 * starts with a bracket and a quote.
 */
const chords = (/** @type {unknown} */ keys) => {
  if (Array.isArray(keys)) return keys.map(String);
  const text = String(keys ?? "");
  if (/^\[\s*"/.test(text.trim())) {
    try {
      const list = JSON.parse(text);
      if (Array.isArray(list) && list.length && list.every((k) => typeof k === "string"))
        return list;
    } catch {}
  }
  return [text];
};

/** The keys she holds down and how long the button stays down, as an act takes them. */
const held = (/** @type {Args} */ args) => ({
  ...(args.modifiers?.length ? { modifiers: args.modifiers } : {}),
  ...(args.hold === undefined ? {} : { hold: Number(args.hold) }),
});

/**
 * @param {Act} act
 * @param {Desk & import("./forward.js").Apps} desk
 */
export function actingTools(act, desk) {
  const { see, view, running, named } = desk;
  const { forward } = forwarding(desk, (pid, invocation) =>
    act("computer.apps.activate", { pid }, invocation),
  );

  /**
   * The app a call names, in front now, and the one it took the front from; neither where it names none.
   * @param {Args} args
   * @param {Invocation} invocation
   */
  const inApp = async (args, invocation) => {
    const app = args.app === undefined ? undefined : await named(args.app);
    return { app, front: await forward(app, invocation) };
  };

  /**
   * Where on the screen she means: a control's middle, or a place on a picture, with what she was
   * told is there.
   * @param {any} raw
   * @param {Invocation} invocation
   * @param {unknown} [picture]
   * @returns {Promise<Spot>}
   */
  const spot = async (raw, invocation, picture = raw?.picture) => {
    const { pictures, seen } = view(invocation);
    if (names(raw)) {
      const ref = seen.ref(raw);
      const { frame, seen: control } = seen.place(ref);
      return { at: centre(frame), ref, seen: control };
    }
    const at = await pictures.point(raw, picture);
    const { ref, seen: control } = seen.at(at) ?? {};
    // A window's own picture shows it even where another covers it: the place is one in it.
    const { target } = await pictures.pictured(picture);
    const window = /** @type {{ window?: number } | undefined} */ (target)?.window;
    const saw = { ...control, ...(window === undefined ? {} : { window }) };
    return { at, ref, ...(Object.keys(saw).length ? { seen: saw } : {}) };
  };

  /** Run an act at a place; one the core refuses because something else is there is remembered. */
  const at = async (
    /** @type {string} */ method,
    /** @type {Record<string, unknown>} */ params,
    /** @type {Invocation} */ invocation,
    /** @type {Spot} */ { ref, seen },
  ) => {
    try {
      return await act(method, { ...params, ...(seen ? { seen } : {}) }, invocation);
    } catch (error) {
      if (ref && seen?.role && /** @type {any} */ (error)?.code === "not_found")
        view(invocation).seen.doubt(ref);
      throw error;
    }
  };

  const turn = wheel(act, desk, { forward, spot });

  /** The close-ups are counted afresh once she acted. */
  const acted = (/** @type {Invocation} */ invocation) => {
    view(invocation).closer = [];
  };

  return {
    async click(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      const { seen } = view(invocation);
      const plain = (args.count ?? 1) === 1 && !args.modifiers?.length && args.hold === undefined;
      acted(invocation);
      const action = args.button === "right" ? "show-menu" : "press";
      const itself = names(args) && plain && args.button !== "middle";
      if (itself && seen.itself(seen.ref(args), action)) {
        // A control is pressed as itself: nothing takes the person's pointer, and its window may
        // be behind theirs (ADR 0830).
        const element = seen.ref(args);
        const params = { element, action, ...costs(args) };
        const result = await act("computer.ax.perform", params, invocation);
        seen.pressed(element, result.element);
        const frame = result.element?.frame;
        const shown = { frames: frame ? [frame] : [], pid: element.pid };
        return shownIn(see, done(result), {
          ...shown,
          kind: "write",
          gist: nameOf(result.element),
        });
      }
      const where = await spot(args, invocation);
      const front = invocation ? (await running()).find((a) => a.active) : undefined;
      const params = {
        ...where.at,
        ...(args.button ? { button: args.button } : {}),
        count: args.count ?? 1,
        ...held(args),
        ...costs(args),
      };
      const result = await at("computer.input.click", params, invocation, where);
      seen.pressed(where.ref);
      const shown = { frames: [spotAt(where.at)], pid: result.app?.pid, gist: where.seen?.title };
      const answer = { ...done(result), ...gaveFront(front, result.app) };
      return shownIn(see, answer, { ...shown, kind: "write" });
    },

    async control(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      const element = view(invocation).seen.ref(args);
      acted(invocation);
      const params = { element, action: String(args.action ?? ""), ...costs(args) };
      const result = await act("computer.ax.perform", params, invocation);
      view(invocation).seen.became(element, result.element);
      const frame = result.element?.frame;
      const answer = done(result, { value: result.element?.value });
      const shown = { frames: frame ? [frame] : [], pid: element.pid };
      return shownIn(see, answer, { ...shown, kind: "write", gist: nameOf(result.element) });
    },

    async type(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      // The keys are meant for the field she pressed last: with another one in focus, none goes out.
      const field = view(invocation).seen.typing();
      acted(invocation);
      const params = {
        text: String(args.text ?? ""),
        ...(args.paste === true ? { paste: true } : {}),
        ...(field ? { seen: field.seen } : {}),
        ...costs(args),
      };
      const result = await act("computer.input.type", params, invocation);
      const reached = field && field.pid === result.app?.pid && field.frame;
      const shown = { frames: reached ? [field.frame] : [], pid: field?.pid };
      return shownIn(see, done(result), { ...shown, kind: "write" });
    },

    async keys(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      const keys = chords(args.keys);
      const { app, front } = await inApp(args, invocation);
      acted(invocation);
      const result = await act("computer.input.keys", { keys, ...costs(args) }, invocation);
      return { ...done(result), ...gaveFront(front, app) };
    },

    async scroll(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      acted(invocation);
      return turn(args, invocation);
    },

    async move(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      const { at: to } = await spot(args, invocation);
      return done(await act("computer.input.move", to, invocation));
    },

    async drag(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      const on = (/** @type {any} */ raw) => spot(raw, invocation, raw?.picture ?? args.picture);
      const [from, to] = [await on(args.from), await on(args.to)];
      const through = [];
      for (const raw of args.through ?? []) through.push((await on(raw)).at);
      acted(invocation);
      const params = {
        from: from.at,
        to: to.at,
        ...(through.length ? { through } : {}),
        ...held(args),
        ...costs(args),
      };
      return done(await at("computer.input.drag", params, invocation, from));
    },
  };
}

// Several steps in one app in one call (ADR 0976). Each says by the words on the screen what to press or
// write in; the desk finds it (`finder.js`) and does it, and the next one follows with no answer of her
// brain in between. Every act is one of the other tools', so what asks the person, her light and what came
// of it are theirs. The steps end at the first that cannot be done. The answer says what was done and
// shows the window as a look does. A web page is opened like an app, and gone on in (ADR 0986).
import { answerWith } from "@endue-ai/app-sdk";
import { gaveFront } from "./behind.js";
import { explain } from "./explain.js";
import { createFinder, Missing } from "./finder.js";
import { forwarding, sleep } from "./forward.js";
import { wasOf } from "./stands.js";

/** @typedef {import("./looking.js").Desk} Desk */
/** @typedef {import("./looking.js").Args} Args */
/** @typedef {import("./views.js").Invocation} Invocation */
/** @typedef {import("./finder.js").Found} Found */
/** @typedef {import("./finder.js").Tree} Tree */
/** @typedef {"press" | "write" | "keys" | "menu" | "open"} Kind */
/** @typedef {{ step: Args, kind: Kind, words: string, was?: import("./stands.js").Was }} Step */
/** @typedef {(args: Args, invocation: Invocation, read?: Tree) => Promise<any>} Tool */
/** @typedef {Record<"click" | "fill" | "type" | "keys" | "menu" | "open" | "switch" | "look", Tool>} Tools */

/** @type {Kind[]} */
const KINDS = ["press", "write", "keys", "menu", "open"];
const SHAPE = "A step is { press }, { write, in }, { keys }, { menu } or { open }: one of them.";
/** The most steps of one call. */
const MOST = 20;
/** The longest line on what was done, in characters: what stays of the answer once newer looks came. */
const ABOUT = 400;
/** The address of a web page. */
const PAGE = /^https?:\/\//i;

/** What a tool answered and what it showed of where it was, apart. */
const parts = (/** @type {any} */ answer) => (answer?.shown ? answer : { result: answer ?? {} });
const roleOf = (/** @type {any} */ e) => e.role.replace(/^AX/, "");
const codeOf = (/** @type {any} */ error) => error?.code;

/** Whether the person ended it: they stopped her, or said no. */
const persons = (/** @type {any} */ error) =>
  codeOf(error) === "permission_denied" ||
  (codeOf(error) === "cancelled" && /stopped/.test(String(error.message)));

/** @param {any} step @returns {Step} */
function read(step) {
  const [kind = "press", more] = KINDS.filter((name) => step?.[name] !== undefined);
  const said = kind === "press" ? step?.press : kind === "write" ? step.in : undefined;
  const words = String(said ?? "").trim();
  if (more || (kind === "press" && !words && step?.n === undefined)) throw new Error(SHAPE);
  return { step, kind, words };
}

const costsOf = (/** @type {Step} */ { step }) => (step.costs ? { costs: step.costs } : {});

/** Whether a step needs the keys where the one before it left them. @param {Step | undefined} step */
const goesOn = (step) =>
  step?.kind === "keys" || (step?.kind === "write" && !step.words && !step.was);

/**
 * @param {Desk & { app(wanted: unknown): Promise<any>, pause?: (ms: number) => Promise<unknown> }} desk
 * @param {Tools} tools the app's other tools, which do each step
 */
export function stepTools(desk, tools) {
  const { view, pause = sleep } = desk;
  const { opened, forward: ahead } = forwarding(desk, (pid, invocation) =>
    tools.switch({ app: String(pid) }, invocation),
  );

  return {
    async steps(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      const { seen } = view(invocation);
      const given = Array.isArray(args.steps) ? args.steps.slice(0, MOST) : [];
      if (!given.length) throw new Error(`Say at least one step. ${SHAPE}`);
      const finder = createFinder({ ...desk, pause }, invocation);
      // Numbers are the last look's: what each stood for is kept before the window is read anew.
      const steps = given.map((/** @type {any} */ step) => ({
        ...read(step),
        ...(step.n === undefined ? {} : { was: wasOf(seen, step.n) }),
      }));
      // The window is another after these: no number of hers stands for anything in it.
      seen.number(0, []);
      /** What names the app they are in: the one she looked at, in front or not. @type {any} */
      let inApp = args.app ?? steps.find(({ was }) => was)?.was?.pid;
      if (inApp !== undefined) finder.goTo(String(inApp));
      /** The app the person had in front, once a step took the front from it, and the one that has it. */
      let [front, reached] = /** @type {any[]} */ ([]);

      /** Have the steps' app in front, for what goes to the keyboard or to a place on the screen. */
      const forward = async () => {
        const app = await finder.app();
        if (!app || app.active) return;
        reached = app;
        const had = await ahead(app, invocation);
        front ??= had;
      };

      const press = async (/** @type {Found} */ { element }, /** @type {object} */ costs) => {
        // What offers no press is clicked where it is, which has to be in sight.
        if (!seen.itself(seen.ref({ element }), "press")) await forward();
        return tools.click({ element, ...costs }, invocation);
      };

      /**
       * Write into a field: in place of what one line holds; in a longer text that holds something,
       * where its caret is. With `keys` the next step needs the keys there, so it is typed.
       * @param {Found} found
       * @param {string} text
       * @param {{ costs: object, keys: boolean }} how
       */
      const write = async ({ e, element }, text, { costs, keys }) => {
        const area = /area$/i.test(e.role);
        const holds = area ? Boolean(e.value) : e.value !== "";
        // A line break at the end of a line presses Return, which only typing does.
        if (!keys && !(area ? holds : text.endsWith("\n"))) {
          try {
            const answer = await tools.fill({ element, text }, invocation);
            const { before, after } = parts(answer).result;
            if (after === text || after !== before) return answer;
          } catch (error) {
            if (codeOf(error) !== "invalid_params") throw error;
          }
          // A field that takes no text from outside is typed in.
        }
        await forward();
        await tools.click({ element }, invocation);
        if (holds && !area) await tools.keys({ keys: ["cmd+a"] }, invocation);
        return tools.type({ text, ...costs }, invocation);
      };

      /** Press or write in what step `i` means. */
      const reach = async (/** @type {number} */ i, /** @type {boolean} */ after) => {
        const step = /** @type {Step} */ (steps[i]);
        const { kind, words, was } = step;
        const costs = costsOf(step);
        const found = await finder.find({ words, was, field: kind === "write" }, after);
        const name = found.label ? `${roleOf(found.e)} “${found.label}”` : roleOf(found.e);
        const how = { costs, keys: goesOn(steps[i + 1]) };
        const answer =
          kind === "press"
            ? await press(found, costs)
            : await write(found, String(step.step.write), how);
        const did = `${kind === "press" ? "pressed" : "wrote in"} ${name}`;
        return { did, answer, field: found.e.field === true };
      };

      /** Choose from the app's menus. */
      const choose = async (/** @type {string[]} */ path) => {
        const app = await finder.app();
        const its = app ? { app: String(app.pid) } : {};
        const answer = await tools.menu({ path, ...its }, invocation);
        const { done, missing, why, under, items } = parts(answer).result;
        if (done) return { did: `chose ${path.join(" > ")}`, answer };
        const has = items?.length ? `${under ?? "It"} has: ${items.join(", ")}.` : "";
        const gone = missing ? `No “${missing}” to choose.` : `${path.join(" > ")} is a menu.`;
        throw new Missing([why ? `“${missing}”: ${why}` : gone, has].filter(Boolean).join(" "));
      };

      /** Open a web page: in the app the steps are in where that opens pages, else in the default browser. */
      const visit = async (/** @type {string} */ url) => {
        if (inApp !== undefined) {
          try {
            return await tools.open({ url, app: inApp }, invocation);
          } catch (error) {
            if (codeOf(error) !== "not_found") throw error;
          }
        }
        return tools.open({ url }, invocation);
      };

      /** Open an app or a page, and be there for the steps after it. */
      const opens = async (/** @type {string} */ wanted) => {
        const page = PAGE.test(wanted);
        const answer = await (page ? visit(wanted) : tools.open({ app: wanted }, invocation));
        inApp = String(parts(answer).result.app?.bundleId ?? wanted);
        await opened(inApp);
        finder.goTo(inApp);
        if (page) await finder.turned();
        return { did: `opened ${page ? new URL(wanted).host : wanted}`, answer };
      };

      /** Do step `i`: what was done, in a few words, and what its tool answered. */
      const take = async (/** @type {number} */ i) => {
        const one = /** @type {Step} */ (steps[i]);
        const { step, kind } = one;
        if (kind === "open") return opens(String(step.open).trim());
        if (kind === "menu") return choose([step.menu].flat().map(String));
        if (kind === "keys") {
          await forward();
          const answer = await tools.keys({ keys: step.keys, ...costsOf(one) }, invocation);
          return { did: `pressed ${[step.keys].flat().join(", ")}`, answer };
        }
        if (goesOn(one)) {
          await forward();
          const text = String(step.write);
          return { did: "typed", answer: await tools.type({ text, ...costsOf(one) }, invocation) };
        }
        try {
          return await reach(i, i > 0);
        } catch (error) {
          // Another thing was there by then and nothing was sent: look again, once.
          if (codeOf(error) !== "not_found") throw error;
          finder.came(undefined, false);
          return reach(i, true);
        }
      };

      /** A look at the window once it stands still, so that her next step can go by it. */
      const shows = async () => {
        const tree = await finder.rest();
        const app = await finder.app();
        const its = app && !app.active ? { app: String(app.pid) } : {};
        const { about, ...rest } = parts(await tools.look(its, invocation, tree)).result;
        const stands = !stopped && !doubted.length && finder.settled(tree);
        return { about, ...(stands ? { settled: true } : {}), ...rest };
      };

      /** @type {{ did: string, line: string }[]} */
      const done = [];
      /** Where the last act was, and what came of it. @type {any[]} */
      let [shown, came] = [];
      /** @type {{ at: number, why: string } | undefined} */
      let stopped;
      /** The steps whose act changed nothing, or may not have gone through. @type {number[]} */
      const doubted = [];
      let looks = true;
      for (const i of steps.keys()) {
        try {
          const { did, answer, field = false } = await take(i);
          const { result, shown: where } = parts(answer);
          const { outcome, note } = result;
          finder.came(outcome, field);
          if (outcome === "same" || outcome === "unsure") doubted.push(i + 1);
          [shown, came] = [where ?? shown, outcome];
          done.push({ did, line: [`${i + 1} ${did}`, outcome, note].filter(Boolean).join(", ") });
        } catch (error) {
          // Nothing was done yet: what a single act would answer.
          if (!i && !(error instanceof Missing)) throw error;
          stopped = { at: i + 1, why: explain(error) };
          looks = !persons(error);
          break;
        }
      }

      // The steps count, whether or not there is still something to look at.
      const { about, ...rest } = looks ? await shows().catch(() => ({})) : {};
      const all = stopped ? `${done.length} of ${steps.length} steps done` : "all steps done";
      const said = [all, done.map(({ did }) => did).join("; ")].filter(Boolean).join(": ");
      const before = doubted.filter((step) => step < done.length);
      const answer = {
        about: [[...said].slice(0, ABOUT).join(""), about].filter(Boolean).join(". "),
        done: done.map(({ line }) => line),
        ...(came ? { outcome: came } : {}),
        // The outcome is the last one's.
        ...(before.length ? { doubted: before } : {}),
        ...(stopped ? { stopped } : {}),
        ...rest,
        ...gaveFront(front, reached),
      };
      return shown ? answerWith(answer, shown) : answer;
    },
  };
}

// Eris's computer-use tools (ADR 0088, ADR 0123): each agent command of app.json as the
// computer.* calls it makes. Every act carries the invocation it serves, so the core holds it as
// the agent's (the person's approval card, the run with its screenshot), and the scope the person's
// app list allows. Plain functions over a bridge, tested on the SDK's test host.
import { actingTools } from "./acting.js";
import { appTools, runningApps } from "./apps.js";
import { behindTools } from "./behind.js";
import { diskTools } from "./disks.js";
import { findingTools } from "./finding.js";
import { lookingTools } from "./looking.js";
import { menuTools } from "./menu.js";
import { phoneTools } from "./phone.js";
import { planTools } from "./plan.js";
import { readingTools } from "./reading.js";
import { stepTools } from "./steps.js";
import { createViews } from "./views.js";
import { windowTools } from "./windows.js";

/** @typedef {{ call(method: string, params: unknown): Promise<any> }} Bridge */
/** @typedef {{ see: object, control: object }} Scopes */
/** @typedef {import("./views.js").Invocation} Invocation */

export const PREFIX = "endue.computer.";
/** The tools that only read. */
const LOOKS = [
  "look",
  "zoom",
  "read",
  "page",
  "find",
  "wait",
  "point",
  "clear-marks",
  "apps",
  "busy",
  "status",
  "verbs",
  "windows",
  "volumes",
];
export const READS = new Set(LOOKS.map((name) => PREFIX + name));
/** The tools, by command id. */
export const TOOLS = [
  ...LOOKS,
  "click",
  "steps",
  "control",
  "type",
  "fill",
  "keys",
  "scroll",
  "move",
  "drag",
  "open",
  "switch",
  "quit",
  "force-quit",
  "hide",
  "menu",
  "do",
  "place",
  "window",
  "plan",
  "phone",
  "eject",
  "empty-trash",
].map((name) => PREFIX + name);
/** The tools that cannot be taken back: the core holds each call for the person (ADR 0662). */
export const IRREVERSIBLE = new Set([`${PREFIX}empty-trash`]);

/** @param {unknown} raw */
const argsOf = (raw) =>
  /** @type {Record<string, any>} */ (raw && typeof raw === "object" ? raw : {});

/**
 * @param {Bridge} bridge
 * @param {() => Scopes} scopes
 * @param {import("./phone.js").Around} around what the phone's tool has beside the computer's calls
 */
export function createTools(bridge, scopes, around) {
  /**
   * An act, as the agent's when an agent's invocation asked for it.
   * @param {string} method
   * @param {Record<string, unknown>} params
   * @param {Invocation} invocation
   */
  const act = (method, params, invocation) =>
    bridge.call(method, {
      ...params,
      ...(invocation ? { invocationId: invocation.invocationId } : {}),
      scope: scopes().control,
    });
  /** @type {import("./where.js").See} */
  const see = (method, params = {}) => bridge.call(method, { ...params, scope: scopes().see });
  /**
   * `see`, for what the asker of `invocation` is told: the core keeps it, and stops an act of the
   * same request whose place, window or field is another one by then (ADR 0897).
   * @param {Invocation} invocation
   * @returns {import("./where.js").See}
   */
  const tell = (invocation) => (method, params) =>
    see(method, {
      ...params,
      ...(invocation ? { invocationId: invocation.invocationId } : {}),
    });

  const apps = runningApps(see);
  /** The main display's area: what a place is on before she was shown any picture. */
  const main = async () => {
    const { displays } = await see("computer.windows").catch(() => ({ displays: [] }));
    const shown = displays.find((/** @type {any} */ d) => d.main) ?? displays[0];
    if (!shown) throw new Error("Look at the screen first: a place is one on a picture.");
    return shown.bounds;
  };
  const desk = {
    see,
    tell,
    view: createViews(main),
    narrow: () => "apps" in scopes().see,
    now: around.now,
    ...apps,
  };

  /** @typedef {(args: Record<string, any>, invocation: Invocation) => Promise<any>} Tool */
  const each = {
    ...lookingTools(desk),
    ...readingTools(desk),
    ...findingTools(desk),
    ...actingTools(act, { ...desk, pause: around.pause }),
    ...appTools(act, see, apps),
    ...menuTools(act, see, apps),
    ...diskTools(act, see, apps.app),
    ...windowTools(act, desk, apps),
    ...planTools(act, apps.app),
    ...phoneTools(act, desk, around),
    ...behindTools(act, desk),
    async status(/** @type {unknown} */ _args, /** @type {Invocation} */ invocation) {
      const params = invocation ? { invocationId: invocation.invocationId } : {};
      const status = await see("computer.permissions.status", params);
      return { ...status, allowedApps: status.allowedApps ?? [] };
    },
  };
  /** @type {Record<string, Tool>} */
  const run = { ...each, ...stepTools({ ...desk, pause: around.pause }, each) };

  /**
   * Run tool `id` with `raw` args for `invocation`.
   * @param {string} id
   * @param {unknown} raw
   * @param {Invocation} invocation
   */
  return (id, raw, invocation) => {
    const tool = run[id.slice(PREFIX.length)];
    if (!tool) return Promise.reject(new Error(`no tool ${id}`));
    return tool(argsOf(raw), invocation);
  };
}

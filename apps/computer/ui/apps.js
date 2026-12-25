// The tools for apps themselves: what runs, what uses the most of the computer and what is installed,
// opening one by the name a person calls it, or a document or a web page in one, bringing one forward,
// quitting it, ending one that hangs, and its verbs (ADR 0123, ADR 0475, ADR 0899, ADR 0931, ADR 0986).
import { done } from "./done.js";

/** @typedef {import("./acting.js").Act} Act */
/** @typedef {import("./where.js").See} See */
/** @typedef {import("./looking.js").Args} Args */
/** @typedef {import("./views.js").Invocation} Invocation */

/** A bundle id, such as com.apple.Safari. */
const BUNDLE = /^[A-Za-z0-9][A-Za-z0-9-]*(\.[A-Za-z0-9-]+)+$/;
/** The most installed apps a search answers. */
const FOUND = 10;
/** The bytes of a megabyte, as Activity Monitor counts them. */
const MB = 1024 * 1024;

/** An address with its scheme, and one of this computer's own servers, which speak plain http. */
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const OWN = /^(localhost|127(\.\d+){3}|\[::1\])(:\d+)?([/?#]|$)/i;

/** A web address as said, written as it is sent: a site alone gets the scheme an address bar gives it. */
function address(/** @type {unknown} */ said) {
  const text = String(said ?? "").trim();
  const whole = SCHEME.test(text) ? text : `${OWN.test(text) ? "http" : "https"}://${text}`;
  try {
    return new URL(whole).href;
  } catch {
    throw new Error(`${text || "Nothing"} is no web address.`);
  }
}

const same = (/** @type {string} */ a, /** @type {string} */ b) =>
  a.normalize("NFC").toLowerCase() === b.normalize("NFC").toLowerCase();

/**
 * The running apps, and one of them by its name, bundle id or pid.
 * @param {See} see
 */
export function runningApps(see) {
  const running = async () => (await see("computer.apps.list")).apps;
  const app = async (/** @type {unknown} */ wanted) => {
    const text = String(wanted ?? "").trim();
    if (!text) throw new Error("Say which app: its name, bundle id or pid.");
    return (await running()).find(
      (/** @type {any} */ a) =>
        String(a.pid) === text || same(a.bundleId ?? "", text) || same(a.name, text),
    );
  };
  /** The same, or an error that says to open it. */
  const named = async (/** @type {unknown} */ wanted) => {
    const found = await app(wanted);
    if (!found) throw new Error(`${wanted} is not running. Open it first.`);
    return found;
  };
  return { running, app, named };
}

/**
 * @param {Act} act
 * @param {See} see
 * @param {ReturnType<typeof runningApps>} apps
 */
export function appTools(act, see, { running, app, named }) {
  /** The bundle id a verb is for: a running app's by name, bundle id or pid, or a bundle id. */
  const bundleOf = async (/** @type {unknown} */ wanted) => {
    if (wanted === undefined) return {};
    const found = await app(wanted);
    if (found?.bundleId) return { app: found.bundleId };
    const id = String(wanted).trim();
    if (BUNDLE.test(id)) return { app: id };
    throw new Error(`${wanted} is not running. Open it first.`);
  };

  const installed = async (/** @type {string} */ name) =>
    (await see("computer.apps.installed", { name, limit: FOUND })).apps;

  /** The one app installed under `name`, or an error that names what comes near. */
  const byName = async (/** @type {string} */ name) => {
    /** @type {any[]} */
    const near = await installed(name).catch((/** @type {any} */ error) => {
      if (error?.code !== "unsupported") throw error;
      throw new Error(`${name} is not running; give its bundle id, such as com.apple.Safari.`);
    });
    const exact = near.filter((a) => same(a.name, name));
    const [one, other] = exact.length ? exact : near;
    if (one && !other) return one.bundleId;
    if (!one) throw new Error(`No app called ${name} is installed here.`);
    const list = (exact.length ? exact : near).map((a) => `${a.name} (${a.bundleId})`).join(", ");
    throw new Error(`Which one is ${name}? Give one's bundle id: ${list}.`);
  };

  /** The bundle id of the app to open something in, running or not; none for the default one. */
  const openerOf = async (/** @type {unknown} */ wanted) => {
    if (wanted === undefined) return {};
    const id = (await app(wanted))?.bundleId ?? String(wanted).trim();
    return { app: BUNDLE.test(id) ? id : await byName(id) };
  };

  return {
    async apps(/** @type {Args} */ args) {
      if (args.installed) return { apps: await installed(String(args.installed)) };
      return {
        apps: (await running())
          .filter((/** @type {any} */ a) => a.regular)
          .map((/** @type {any} */ a) => ({
            name: a.name,
            bundleId: a.bundleId,
            pid: a.pid,
            front: a.active,
          })),
      };
    },

    async busy(/** @type {Args} */ args) {
      const limit = args.limit === undefined ? {} : { limit: Number(args.limit) };
      const { apps, cores } = await see("computer.apps.usage", limit);
      return {
        apps: apps.map((/** @type {any} */ a) => ({
          name: a.name,
          bundleId: a.bundleId,
          pid: a.pid,
          cpu: a.cpu,
          memoryMb: Math.round(a.memory / MB),
          processes: a.processes,
        })),
        ...(cores ? { cores } : {}),
      };
    },

    async open(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      if (args.file !== undefined && args.url !== undefined)
        throw new Error("Open a file or a url, one at a time.");
      if (args.file !== undefined) {
        // A document in the app named, or its default app (ADR 0477); the core refuses programs.
        const params = { file: String(args.file), ...(await openerOf(args.app)) };
        return done(await act("computer.files.open", params, invocation));
      }
      if (args.url !== undefined) {
        // A page in the browser named, or the default one (ADR 0986).
        const params = { url: address(args.url), ...(await openerOf(args.app)) };
        return done(await act("computer.pages.open", params, invocation));
      }
      const found = await app(args.app);
      if (found) return done(await act("computer.apps.activate", { pid: found.pid }, invocation));
      const wanted = String(args.app ?? "").trim();
      const bundleId = BUNDLE.test(wanted) ? wanted : await byName(wanted);
      return done(await act("computer.apps.launch", { bundleId }, invocation));
    },

    async switch(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      const { pid } = await named(args.app);
      return done(await act("computer.apps.activate", { pid }, invocation));
    },

    async quit(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      const found = await app(args.app);
      if (!found) throw new Error(`${args.app} is not running.`);
      return done(await act("computer.apps.quit", { pid: found.pid }, invocation));
    },

    async "force-quit"(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      const found = await app(args.app);
      if (!found) throw new Error(`${args.app} is not running.`);
      return done(await act("computer.apps.quit", { pid: found.pid, force: true }, invocation));
    },

    async verbs(/** @type {Args} */ args) {
      const { app: front, verbs } = await see("computer.verbs", await bundleOf(args.app));
      const about = front && { name: front.name, bundleId: front.bundleId, pid: front.pid };
      return { ...(about ? { app: about } : {}), verbs };
    },

    async do(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      const verb = String(args.verb ?? "").trim();
      if (!verb) throw new Error("Say which verb: endue.computer.verbs lists them.");
      const about = args.about === undefined ? {} : { about: String(args.about) };
      const params = { ...(await bundleOf(args.app)), verb, ...about };
      const result = await act("computer.do", params, invocation);
      return { done: result.done, ...(result.path ? { path: result.path } : {}), ...done(result) };
    },
  };
}

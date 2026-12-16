// Eris's computer-use tools (ADR 0088, ADR 0123): each agent command of app.json as the
// computer.* calls it makes. Every act carries the invocation it serves, so the core holds it as
// the agent's (the person's approval card, the run with its screenshot), and the scope the person's
// app list allows. Plain functions over a bridge, tested on the SDK's test host.
import { diskTools } from "./disks.js";
import { outline, point, refOf } from "./outline.js";

/** @typedef {{ call(method: string, params: unknown): Promise<any> }} Bridge */
/** @typedef {{ see: object, control: object }} Scopes */
/** @typedef {{ invocationId: string, caller: string } | undefined} Invocation */

export const PREFIX = "endue.computer.";
/** The tools, by command id. */
export const TOOLS = [
  "look",
  "find",
  "point",
  "clear-marks",
  "click",
  "type",
  "keys",
  "scroll",
  "move",
  "drag",
  "quit",
  "status",
  "open",
  "switch",
  "apps",
  "verbs",
  "do",
  "windows",
  "place",
  "window",
  "hide",
  "volumes",
  "eject",
  "empty-trash",
].map((name) => PREFIX + name);
/** The tools that only read. */
export const READS = new Set(
  ["look", "find", "point", "clear-marks", "apps", "status", "verbs", "windows", "volumes"].map(
    (name) => PREFIX + name,
  ),
);
/** The tools that cannot be taken back: the core holds each call for the person (ADR 0662). */
export const IRREVERSIBLE = new Set([`${PREFIX}empty-trash`]);

/** The display that holds most of `frame`, else the main one. */
const displayOf = (/** @type {any[]} */ displays, /** @type {any} */ frame) => {
  const overlap = (/** @type {any} */ d) =>
    Math.max(
      0,
      Math.min(d.bounds.x + d.bounds.width, frame.x + frame.width) - Math.max(d.bounds.x, frame.x),
    ) *
    Math.max(
      0,
      Math.min(d.bounds.y + d.bounds.height, frame.y + frame.height) -
        Math.max(d.bounds.y, frame.y),
    );
  const best = [...displays].sort((a, b) => overlap(b) - overlap(a))[0];
  return best && overlap(best) > 0 ? best : displays.find((d) => d.main);
};

/** A bundle id, such as com.apple.Safari. */
const BUNDLE = /^[A-Za-z0-9][A-Za-z0-9-]*(\.[A-Za-z0-9-]+)+$/;

/** A screenshot an agent reads: at most this many pixels. */
const SHOT = { maxWidth: 1280, maxHeight: 800 };

/** @param {unknown} raw */
const argsOf = (raw) =>
  /** @type {Record<string, any>} */ (raw && typeof raw === "object" ? raw : {});

/**
 * @param {Bridge} bridge
 * @param {() => Scopes} scopes
 */
export function createTools(bridge, scopes) {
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
  const see = (method, params = {}) => bridge.call(method, { ...params, scope: scopes().see });

  const running = async () => (await see("computer.apps.list")).apps;

  /** A running app by name, bundle id or pid. */
  const app = async (/** @type {unknown} */ wanted) => {
    const text = String(wanted ?? "").trim();
    if (!text) throw new Error("Say which app: its name, bundle id or pid.");
    const lower = text.toLowerCase();
    const apps = await running();
    const found = apps.find(
      (a) =>
        String(a.pid) === text ||
        a.bundleId?.toLowerCase() === lower ||
        a.name.toLowerCase() === lower,
    );
    return found;
  };

  /** The bundle id a verb is for: a running app's by name, bundle id or pid, or a bundle id. */
  const bundleOf = async (/** @type {unknown} */ wanted) => {
    if (wanted === undefined) return {};
    const found = await app(wanted);
    if (found?.bundleId) return { app: found.bundleId };
    const id = String(wanted).trim();
    if (BUNDLE.test(id)) return { app: id };
    throw new Error(`${wanted} is not running. Open it first.`);
  };

  /** The window a call names: its id, else the front window of the app named or of the app in front. */
  const windowOf = async (/** @type {Record<string, any>} */ args) => {
    if (typeof args.window === "number") return args.window;
    const owner =
      args.app === undefined ? (await running()).find((a) => a.active) : await app(args.app);
    if (!owner) throw new Error(`${args.app ?? "No app"} is not running.`);
    const { windows } = await see("computer.windows", { all: true });
    const found = windows.find((/** @type {any} */ w) => w.pid === owner.pid && w.layer === 0);
    if (!found) throw new Error(`${owner.name} has no window.`);
    return found.id;
  };

  /** The root of a read: the named app's element, or the frontmost app's focused window. */
  const rootOf = async (/** @type {unknown} */ wanted) => {
    if (wanted === undefined) return {};
    const found = await app(wanted);
    if (!found) throw new Error(`${wanted} is not running. Open it first.`);
    return { root: { pid: found.pid, path: [] } };
  };

  /** @type {Record<string, (args: Record<string, any>, invocation: Invocation) => Promise<unknown>>} */
  const run = {
    ...diskTools(act, see, app, done),
    async look(args) {
      const root = await rootOf(args.app);
      const tree = await see("computer.ax.tree", { ...root, depth: args.depth ?? 8, nodes: 300 });
      const answer = {
        app: tree.app
          ? { name: tree.app.name, bundleId: tree.app.bundleId, pid: tree.pid }
          : undefined,
        elements: outline(tree.nodes, tree.pid),
        truncated: tree.truncated,
      };
      if (args.screenshot === false) return answer;
      const shot = await see("computer.screenshot", SHOT);
      const screen = {
        width: shot.width,
        height: shot.height,
        scale: shot.scale,
        bounds: shot.bounds,
      };
      // The picture stays at the top of the answer, `image` (base64) beside its `mediaType`: the
      // shape the core lifts into a picture for the brain, never sent as text (ADR 0466).
      if (typeof shot.image !== "string") return { ...answer, screen };
      return { ...answer, screen, image: shot.image, mediaType: shot.mediaType };
    },
    async find(args) {
      const root = await rootOf(args.app);
      const found = await see("computer.ax.find", {
        ...root,
        ...(args.role ? { role: args.role } : {}),
        ...(args.title ? { title: args.title } : {}),
        limit: args.limit ?? 20,
      });
      return { elements: outline(found.elements, found.pid) };
    },
    async point(args) {
      // A ring over any app (ADR 0635): what the brain saw on the screen, else the control the
      // accessibility tree names. It only shows, so it is a read. With stay it is a teaching mark
      // that stays until it is cleared, numbered by its step (ADR 0787).
      const ring = (/** @type {any} */ frame) =>
        see("computer.point", {
          frame,
          ...(args.caption ? { caption: String(args.caption) } : {}),
          ...(args.stay === true ? { stay: true } : {}),
          ...(args.step === undefined ? {} : { step: Number(args.step) }),
          ...(args.seconds === undefined || args.stay === true
            ? {}
            : { seconds: Number(args.seconds) }),
        });
      /** How long it shows: seconds, or until the person clears it. */
      const lasts = (/** @type {number} */ seconds) =>
        args.stay === true ? { stays: true } : { seconds };
      if (args.frame) {
        const { seconds } = await ring(frameOf(args.frame));
        return { found: true, frame: frameOf(args.frame), ...lasts(seconds) };
      }
      if (!args.title && !args.role) {
        throw new Error("Say what to show: its title (and role), or the frame you saw.");
      }
      const root = await rootOf(args.app);
      const found = await see("computer.ax.find", {
        ...root,
        ...(args.role ? { role: args.role } : {}),
        ...(args.title ? { title: args.title } : {}),
        limit: 1,
      });
      const element = found.elements.find((/** @type {any} */ e) => e.frame);
      if (!element) {
        return {
          found: false,
          hint: "Not in the app's interface. Look at the screen with endue.computer.look, then call again with the frame you saw (x, y, width, height in screen points).",
        };
      }
      const { seconds } = await ring(element.frame);
      const [seen] = outline([element], found.pid);
      return { found: true, ...seen, frame: element.frame, ...lasts(seconds) };
    },
    async "clear-marks"() {
      await see("computer.point.clear", {});
      return { cleared: true };
    },
    async click(args, invocation) {
      if (args.element) {
        const element = refOf(args.element);
        return done(await act("computer.ax.perform", { element, action: "press" }, invocation));
      }
      const at = point(args);
      const params = {
        ...at,
        ...(args.button ? { button: args.button } : {}),
        count: args.count ?? 1,
      };
      return done(await act("computer.input.click", params, invocation));
    },
    async type(args, invocation) {
      return done(await act("computer.input.type", { text: String(args.text ?? "") }, invocation));
    },
    async keys(args, invocation) {
      const keys = Array.isArray(args.keys) ? args.keys.map(String) : [String(args.keys ?? "")];
      return done(await act("computer.input.keys", { keys }, invocation));
    },
    async scroll(args, invocation) {
      const at = args.x === undefined ? {} : { at: point(args) };
      const params = { ...at, dx: args.dx ?? 0, dy: args.dy ?? 0 };
      return done(await act("computer.input.scroll", params, invocation));
    },
    async move(args, invocation) {
      return done(await act("computer.input.move", point(args), invocation));
    },
    async drag(args, invocation) {
      const params = { from: point(args.from), to: point(args.to) };
      return done(await act("computer.input.drag", params, invocation));
    },
    async quit(args, invocation) {
      const found = await app(args.app);
      if (!found) throw new Error(`${args.app} is not running.`);
      return done(await act("computer.apps.quit", { pid: found.pid }, invocation));
    },
    async status(_args, invocation) {
      const params = invocation ? { invocationId: invocation.invocationId } : {};
      const status = await see("computer.permissions.status", params);
      return { ...status, allowedApps: status.allowedApps ?? [] };
    },
    async open(args, invocation) {
      if (args.file !== undefined) {
        // A document in the app named, or its default app (ADR 0477); the core refuses programs.
        const params = { file: String(args.file), ...(await bundleOf(args.app)) };
        return done(await act("computer.files.open", params, invocation));
      }
      const found = await app(args.app);
      if (found) return done(await act("computer.apps.activate", { pid: found.pid }, invocation));
      const id = String(args.app ?? "").trim();
      if (!BUNDLE.test(id)) {
        throw new Error(`${id} is not running; give its bundle id, such as com.apple.Safari.`);
      }
      return done(await act("computer.apps.launch", { bundleId: id }, invocation));
    },
    async switch(args, invocation) {
      const found = await app(args.app);
      if (!found) throw new Error(`${args.app} is not running. Open it first.`);
      return done(await act("computer.apps.activate", { pid: found.pid }, invocation));
    },
    async verbs(args) {
      const answer = await see("computer.verbs", await bundleOf(args.app));
      const front = answer.app;
      return {
        ...(front ? { app: { name: front.name, bundleId: front.bundleId, pid: front.pid } } : {}),
        verbs: answer.verbs,
      };
    },
    async do(args, invocation) {
      const verb = String(args.verb ?? "").trim();
      if (!verb) throw new Error("Say which verb: endue.computer.verbs lists them.");
      const about = args.about === undefined ? {} : { about: String(args.about) };
      const params = { ...(await bundleOf(args.app)), verb, ...about };
      const result = await act("computer.do", params, invocation);
      return { done: result.done, ...(result.path ? { path: result.path } : {}), ...done(result) };
    },
    async windows(args) {
      const seen = await see("computer.windows", args.all ? { all: true } : {});
      return {
        displays: seen.displays.map((/** @type {any} */ d) => ({
          id: d.id,
          frame: d.bounds,
          work: d.work ?? d.bounds,
          main: d.main,
        })),
        windows: seen.windows
          .filter((/** @type {any} */ w) => w.layer === 0)
          .map((/** @type {any} */ w) => ({
            window: w.id,
            app: w.app,
            bundleId: w.bundleId,
            ...(w.title ? { title: w.title } : {}),
            frame: w.bounds,
            display: displayOf(seen.displays, w.bounds)?.id,
            ...(w.onScreen ? {} : { minimized: true }),
          })),
      };
    },
    async place(args, invocation) {
      const window = await windowOf(args);
      const where = args.frame
        ? { frame: args.frame }
        : {
            ...(args.place ? { place: String(args.place) } : {}),
            ...(args.display === undefined ? {} : { display: Number(args.display) }),
          };
      const params = { window, act: "frame", ...where };
      return windowDone(await act("computer.windows.act", params, invocation));
    },
    async window(args, invocation) {
      const window = await windowOf(args);
      const params = { window, act: String(args.act ?? "") };
      return windowDone(await act("computer.windows.act", params, invocation));
    },
    async apps() {
      const apps = await running();
      return {
        apps: apps
          .filter((a) => a.regular)
          .map((a) => ({ name: a.name, bundleId: a.bundleId, pid: a.pid, front: a.active })),
      };
    },
  };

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

/** A frame from an agent's args: four finite numbers, with an area. */
function frameOf(/** @type {any} */ raw) {
  const frame = {
    x: Number(raw?.x),
    y: Number(raw?.y),
    width: Number(raw?.width),
    height: Number(raw?.height),
  };
  const finite = Object.values(frame).every(Number.isFinite);
  if (!finite || frame.width <= 0 || frame.height <= 0) {
    throw new Error("frame is { x, y, width, height } in screen points, with an area.");
  }
  return frame;
}

/** What a window act tells the agent: what it did, and the window after (none once closed). */
function windowDone(/** @type {any} */ result) {
  const window = result.window;
  return {
    summary: result.summary,
    ...(window ? { window: { window: window.id, frame: window.bounds } } : {}),
  };
}

/** What an act tells the agent: what it did, and the app it reached. */
function done(/** @type {any} */ result) {
  const answer = { summary: result.summary };
  if (result.app)
    answer.app = { name: result.app.name, bundleId: result.app.bundleId, pid: result.app.pid };
  return answer;
}

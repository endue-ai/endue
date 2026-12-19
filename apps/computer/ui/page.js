// The Computer page's logic (ADR 0123): the OS permissions computer use needs (Accessibility,
// Screen Recording) with why, a button to ask and one to open System Settings; the apps Eris may
// operate (the setting endue.computer.apps); Stop and Resume; and what was done lately, from
// computer.activity. The view is handed in, so the tests drive it on the SDK's test host. It reads
// the permissions again when its window is seen, and every POLL ms while one is missing (#1214).
import { bannerModel, HIDDEN } from "./banner.js";
import { agentName } from "./invocations.js";

const SEE = { permission: "computer:see" };
const CONTROL = { permission: "computer:control" };
/** The acts the page lists, newest first. */
export const RECENT = 20;
/** How long the banner stays after an agent's last act, as the desk's own over other apps. */
export const LINGER = 10_000;
/** How often a visible page reads the permissions while one is missing: a preflight, no prompt. */
export const POLL = 3_000;

/**
 * @typedef {"accessibility" | "screen-recording"} OsPermission
 * @typedef {{ id: OsPermission, label: string, granted: boolean, why: string, note: string }} PermissionRow
 * @typedef {{ when: string, who: string, what: string, app: string, state: string }} ActRow
 * @typedef {{ state: "loading" | "ready" | "unsupported" | "failed", message: string,
 *   permissions: PermissionRow[], bundleId: string | null, stopped: boolean, apps: string[],
 *   recent: ActRow[], banner: import("./banner.js").Banner }} Shown
 * @typedef {{ show(shown: Shown): void, status(text: string): void }} View
 * @typedef {{ call(method: string, params: unknown): Promise<any>,
 *   onEvent(listener: (event: any) => void): () => void }} Bridge
 * @typedef {{ get<T>(key: string): Promise<T | undefined>, set(key: string, value: unknown): Promise<void> }} Settings
 * @typedef {{ t: import("./words.js").Say, language(): string,
 *   onChange(listener: (language: string) => void): () => void }} Messages
 * @typedef {{ addEventListener(type: string, listener: () => void): void }} Events
 * @typedef {{ window: Events, document: Events & { visibilityState: string } }} Presence
 *   the page's window and document, watched to read the permissions again when they are seen
 */

/**
 * @param {{ bridge: Bridge, settings: Settings, messages: Messages }} ctx
 * @param {View} view
 * @param {Presence} [presence] none in tests that do not watch it: then the page never polls
 * @param {() => string} [now]
 */
export function createPage(
  ctx,
  view,
  presence,
  now = () => new Date().toLocaleTimeString(ctx.messages.language()),
) {
  const { bridge, settings } = ctx;
  const { t } = ctx.messages;
  /** @type {Shown} */
  const shown = {
    state: "loading",
    message: "",
    permissions: [],
    bundleId: null,
    stopped: false,
    apps: [],
    recent: [],
    banner: HIDDEN,
  };
  const draw = () => view.show({ ...shown, recent: [...shown.recent] });
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let idle;
  /** The last act of an agent, which the banner says again when the language changes. */
  /** @type {any} */
  let lastAct;
  /** What the status line says, worded again when the language changes. */
  /** @type {(() => string) | undefined} */
  let note;
  const say = (/** @type {() => string} */ words) => {
    note = words;
    view.status(words());
  };

  /** What was asked of macOS in this run: Screen Recording's settings list endue only then. */
  /** @type {Set<OsPermission>} */
  const asked = new Set();
  /** Screen Recording was asked for or its settings opened: a grant applies at the next start. */
  let screenAsked = false;

  /** @type {ReturnType<typeof setInterval> | undefined} */
  let poll;
  const visible = () => presence?.document.visibilityState !== "hidden";
  // A visible page reads again every POLL ms while a permission is missing, and stops otherwise.
  const watch = () => {
    const missing = shown.state === "ready" && shown.permissions.some((p) => !p.granted);
    if (presence && visible() && missing) poll ??= setInterval(() => void refresh(), POLL);
    else if (poll !== undefined) {
      clearInterval(poll);
      poll = undefined;
    }
  };

  const refresh = async () => {
    try {
      const status = await bridge.call("computer.permissions.status", { scope: SEE });
      shown.permissions = [
        {
          id: "accessibility",
          label: t("perm.accessibility"),
          granted: status.accessibility,
          why: t("why.accessibility"),
          note: "",
        },
        {
          id: "screen-recording",
          label: t("perm.screenRecording"),
          granted: status.screenRecording,
          why: t("why.screenRecording"),
          // macOS applies a Screen Recording grant when endue starts again (ADR 0120).
          note: screenAsked && !status.screenRecording ? t("perm.restart") : "",
        },
      ];
      shown.bundleId = status.bundleId ?? null;
      shown.stopped = status.stopped;
      shown.state = "ready";
      shown.message = shown.bundleId
        ? t("os.bundle", { bundle: shown.bundleId })
        : t("os.terminal");
    } catch (error) {
      const code = /** @type {{ code?: string }} */ (error).code;
      shown.state = code === "unsupported" ? "unsupported" : "failed";
      shown.message =
        code === "unsupported" ? t("os.unsupported") : t("os.failed", { error: message(error) });
    }
    shown.apps = (await settings.get("apps").catch(() => undefined)) ?? [];
    draw();
    watch();
  };
  presence?.window.addEventListener("focus", () => void refresh());
  presence?.document.addEventListener("visibilitychange", () => {
    if (visible()) void refresh();
    else watch();
  });

  /** @param {any} data computer.activity's data */
  const heard = (data) => {
    if (data.agent) lastAct = data;
    shown.banner = bannerModel(shown.banner, data, t);
    clearTimeout(idle);
    // The banner stays up while an agent keeps acting, and goes LINGER ms after its last act;
    // an act waiting for the person's hands keeps it until it goes on or ends (ADR 0784), and Eris
    // watching the person keeps it until she is done (ADR 0833), which is no act and no row.
    const going = data.state === "acting" || data.state === "waiting";
    const watches = data.state === "watching" || data.state === "watched";
    const stays = data.state === "waiting" || data.state === "watching";
    if (shown.banner.visible && !shown.banner.stopped && !stays) {
      idle = setTimeout(() => {
        shown.banner = HIDDEN;
        draw();
      }, LINGER);
    }
    if (data.state === "stopped" || data.state === "resumed") {
      shown.stopped = data.state === "stopped";
    } else if (!going && !watches) {
      const row = {
        when: now(),
        who: data.agent ? agentName(data.agent, t) : data.caller,
        what: data.action ?? "",
        app: data.app ?? "",
        state: data.state,
      };
      shown.recent = [row, ...shown.recent].slice(0, RECENT);
    }
    draw();
  };
  bridge.onEvent((event) => {
    if (event.event === "computer.activity") heard(event.data);
  });

  /** @param {() => Promise<unknown>} work @param {() => string} done */
  const doing = async (work, done) => {
    try {
      await work();
      say(done);
    } catch (error) {
      say(() => message(error));
    }
    await refresh();
  };

  // The page says again what it holds in words: the banner, the status line, the OS rows.
  ctx.messages.onChange(() => {
    if (shown.banner.stopped)
      shown.banner = bannerModel(HIDDEN, { state: "stopped", caller: "core" }, t);
    else if (shown.banner.visible && lastAct) shown.banner = bannerModel(HIDDEN, lastAct, t);
    if (note) view.status(note());
    void refresh();
  });

  /** @param {OsPermission} permission */
  const request = (permission) => {
    asked.add(permission);
    if (permission === "screen-recording") screenAsked = true;
    return bridge.call("computer.permissions.request", { permission, scope: SEE });
  };
  /** @param {OsPermission} permission */
  const open = async (permission) => {
    // Screen Recording's list names endue only once endue has asked: ask first, once a run.
    const granted = shown.permissions.find((p) => p.id === permission)?.granted;
    if (permission === "screen-recording" && !asked.has(permission) && !granted)
      await request(permission).catch(() => {});
    if (permission === "screen-recording") screenAsked = true;
    await bridge.call("computer.permissions.open", { permission, scope: SEE });
  };

  const saveApps = (/** @type {string[]} */ apps) =>
    doing(
      () => settings.set("apps", apps),
      () => (apps.length ? t("done.apps", { count: apps.length }) : t("done.everyApp")),
    );

  return {
    ready: refresh(),
    refresh,
    /** @param {OsPermission} permission */
    ask: (permission) =>
      doing(
        () => request(permission),
        () => t("done.asked"),
      ),
    /** @param {OsPermission} permission */
    openSettings: (permission) =>
      doing(
        () => open(permission),
        () => t("done.settings"),
      ),
    stop: () =>
      doing(
        () => bridge.call("computer.stop", { scope: CONTROL }),
        () => t("done.stopped"),
      ),
    resume: () =>
      doing(
        () => bridge.call("computer.stop", { resume: true, scope: CONTROL }),
        () => t("done.resumed"),
      ),
    /** @param {string} id */
    addApp: (id) => {
      const app = id.trim();
      if (!/^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(app)) {
        say(() => (app ? t("error.notBundle", { app }) : t("error.noBundle")));
        return Promise.resolve();
      }
      return saveApps([...new Set([...shown.apps, app])]);
    },
    /** @param {string} id */
    removeApp: (id) => saveApps(shown.apps.filter((app) => app !== id)),
  };
}

const message = (/** @type {unknown} */ error) =>
  error instanceof Error ? error.message : String(error);

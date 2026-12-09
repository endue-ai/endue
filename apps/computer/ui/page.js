// The Computer page's logic (ADR 0123): the OS permissions computer use needs (Accessibility,
// Screen Recording) with why, a button to ask and one to open System Settings; the apps Eris may
// operate (the setting endue.computer.apps); Stop and Resume; and what was done lately, from
// computer.activity. The view is handed in, so the tests drive it on the SDK's test host.
import { bannerModel, HIDDEN } from "./banner.js";
import { agentName } from "./invocations.js";

const SEE = { permission: "computer:see" };
const CONTROL = { permission: "computer:control" };
/** The acts the page lists, newest first. */
export const RECENT = 20;
/** How long the banner stays after an agent's last act, as the desk's own over other apps. */
export const LINGER = 10_000;

/**
 * @typedef {"accessibility" | "screen-recording"} OsPermission
 * @typedef {{ id: OsPermission, label: string, granted: boolean, why: string }} PermissionRow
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
 */

/**
 * @param {{ bridge: Bridge, settings: Settings, messages: Messages }} ctx
 * @param {View} view
 * @param {() => string} [now]
 */
export function createPage(
  ctx,
  view,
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

  const refresh = async () => {
    try {
      const status = await bridge.call("computer.permissions.status", { scope: SEE });
      shown.permissions = [
        {
          id: "accessibility",
          label: t("perm.accessibility"),
          granted: status.accessibility,
          why: t("why.accessibility"),
        },
        {
          id: "screen-recording",
          label: t("perm.screenRecording"),
          granted: status.screenRecording,
          why: t("why.screenRecording"),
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
  };

  /** @param {any} data computer.activity's data */
  const heard = (data) => {
    if (data.agent) lastAct = data;
    shown.banner = bannerModel(shown.banner, data, t);
    clearTimeout(idle);
    // The banner stays up while an agent keeps acting, and goes LINGER ms after its last act.
    if (shown.banner.visible && !shown.banner.stopped) {
      idle = setTimeout(() => {
        shown.banner = HIDDEN;
        draw();
      }, LINGER);
    }
    if (data.state === "stopped" || data.state === "resumed") {
      shown.stopped = data.state === "stopped";
    } else if (data.state !== "acting") {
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
        () => bridge.call("computer.permissions.request", { permission, scope: SEE }),
        () => t("done.asked"),
      ),
    /** @param {OsPermission} permission */
    openSettings: (permission) =>
      doing(
        () => bridge.call("computer.permissions.open", { permission, scope: SEE }),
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

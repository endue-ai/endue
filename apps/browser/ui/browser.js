// The Browser's behaviour: one web view under the toolbar (web.*, ADR 0216), which the desk draws
// over this page's #page at the box the view reports. This page never sees the web page: it asks
// for an address and hears what the view shows. view.js holds the DOM, main.js the SDK, agent.js
// what the desk's assistant does in the page.
import { caught } from "@endue-ai/ui";
import { addressOf, SEARCH } from "./address.js";

/** The manifest's defaults, for a setting nobody set. */
const DEFAULTS = { home: "https://endue.ai/", search: SEARCH };

const SCOPE = { permission: "web:browse" };

/**
 * @typedef {import("@endue-ai/ui").ErrorPanel} ErrorPanel
 * @typedef {{ x: number, y: number, width: number, height: number }} Box
 * @typedef {{ url: string, title: string, loading: boolean, canGoBack: boolean, canGoForward: boolean,
 *   viewId: string, refused?: string, closed?: boolean }} Shown
 * @typedef {{
 *   call(method: string, params: object): Promise<any>,
 *   onEvent(listener: (event: { event: string, data: any }) => void): () => void,
 *   ask(permission: object, reason: string): Promise<{ granted: boolean }>,
 *   setting(key: string): Promise<unknown>,
 *   restored: unknown,
 *   t: import("./words.js").Say,
 * }} Desk
 * @typedef {{
 *   shows(state: { url: string, loading: boolean, canGoBack: boolean, canGoForward: boolean }): void,
 *   note(said: ErrorPanel | null): void,
 *   box(): Box,
 * }} View
 */

/** The bridge's error code of a failed call. */
const codeOf = (error) => (error && typeof error === "object" ? error.code : undefined);

/**
 * @param {Desk} desk
 * @param {View} view
 */
export function createBrowser(desk, view) {
  const { t } = desk;
  /** What the note says, worded again when the language changes. */
  /** @type {(() => ErrorPanel) | undefined} */
  let noting;
  const say = (/** @type {(() => ErrorPanel) | undefined} */ words) => {
    noting = words;
    view.note(words?.() ?? null);
  };
  /** @type {string | undefined} */
  let viewId;
  /** The address the window shows, kept over a sleep. */
  let url = "";
  /** The address the view last said it is at. */
  let at = "";
  /** What was asked for and has not come yet: the address before it, and whether it began to load. */
  /** @type {{ from: string, began: boolean } | undefined} */
  let asked;
  let title = "";
  let search;
  /** The origin last told to the desk. The pane supplies the rest of the box. */
  let placed = "";
  /** Whether the page loads now, and who waits for it to rest (`settled`). */
  let loading = false;
  let canGoBack = false;
  let canGoForward = false;
  /** @type {Set<() => void>} */
  const waiting = new Set();
  const loads = (now) => {
    loading = now;
    for (const look of [...waiting]) look();
  };

  const idle = { url: "", loading: false, canGoBack: false, canGoForward: false };

  /** A call that needs web:browse: asked for once when the app does not hold it yet. */
  async function allowed(method, params) {
    try {
      return await desk.call(method, params);
    } catch (error) {
      if (codeOf(error) !== "permission_denied") throw error;
      const asked = await desk.ask(SCOPE, t("why.browse"));
      if (!asked.granted) throw error;
      return desk.call(method, params);
    }
  }

  /** Why no page shows, and a button that asks for it again. */
  function failed(error) {
    const code = codeOf(error);
    const retry = () => void load(url);
    if (code === "permission_denied")
      say(() => ({ text: t("note.denied"), tone: "attention", icon: "lock", retry }));
    else if (code === "unsupported") say(() => ({ text: t("note.unsupported"), tone: "warning" }));
    else say(() => ({ ...caught(error, t("note.failed")), retry }));
  }

  /** Place the page below the toolbar and let the compositor follow the pane's size. */
  async function place() {
    if (viewId === undefined) return;
    const box = view.box();
    const told = `${viewId} ${box.x} ${box.y}`;
    if (told === placed) return;
    placed = told;
    await desk.call("web.place", { viewId, ...box, fill: true }).catch(() => {});
  }

  /** Loads run one at a time: a second one waits for the view the first one opens. */
  let turn = Promise.resolve();

  /** Show `address`: in the view there is, or in a new one. */
  function load(address) {
    const mine = turn.then(() => show(address));
    turn = mine.catch(() => {});
    return mine;
  }

  async function show(address) {
    url = address;
    asked = { from: at, began: false };
    say(undefined);
    view.shows({ ...idle, url: address, loading: true });
    loads(true);
    try {
      if (viewId === undefined) {
        const opened = await allowed("web.open", { url: address, scope: SCOPE });
        viewId = opened.viewId;
        placed = "";
        await place();
      } else {
        await allowed("web.load", { viewId, url: address, scope: SCOPE });
      }
      // The page takes the keys: what is typed next goes to it.
      await desk.call("web.focus", { viewId }).catch(() => {});
    } catch (error) {
      asked = undefined;
      view.shows({ ...idle, url: address });
      loads(false);
      failed(error);
    }
  }

  const step = (to) => {
    if (viewId !== undefined) void desk.call("web.go", { viewId, to }).catch(() => {});
  };

  /** @param {Shown} shown */
  function changed(shown) {
    if (shown.viewId !== viewId) return;
    if (shown.closed) {
      viewId = undefined;
      placed = at = "";
      asked = undefined;
      canGoBack = canGoForward = false;
      view.shows({ ...idle, url });
      loads(false);
      return;
    }
    title = shown.title;
    // Until the page asked for comes, the view is still at the one before it: the address stays
    // the one asked, unless the load ends with the view where it was.
    if (asked && shown.loading) asked.began = true;
    if (asked && (shown.url !== asked.from || (asked.began && !shown.loading))) asked = undefined;
    if (!asked && shown.url !== "") url = shown.url;
    at = shown.url;
    canGoBack = shown.canGoBack;
    canGoForward = shown.canGoForward;
    loads(shown.loading);
    view.shows({ ...shown, url });
    if (shown.refused)
      say(() => ({ text: t("note.refused", { site: String(shown.refused) }), tone: "warning" }));
  }

  return {
    /** The desk's language changed: the note says itself again. */
    speak: () => view.note(noting?.() ?? null),
    /** Open on the address kept over a sleep, else on the home page. */
    async start() {
      desk.onEvent((event) => {
        if (event.event === "web.changed") changed(event.data);
      });
      // A setting the person set, then init.yaml's, then the manifest's default (ADR 0031).
      const init = await desk.call("init.get", {}).catch(() => ({ settings: {} }));
      const setting = async (name) =>
        (await desk.setting(name).catch(() => undefined)) ??
        init.settings?.[`endue.browser.${name}`] ??
        DEFAULTS[name];
      search = await setting("search");
      const kept = /** @type {{ url?: unknown } | undefined} */ (desk.restored)?.url;
      const home = await setting("home");
      const first = typeof kept === "string" && kept !== "" ? kept : home;
      const address = typeof first === "string" ? addressOf(first, searching()) : undefined;
      if (address) await load(address);
      else view.shows(idle);
    },
    /** What the person typed and entered. */
    go(typed) {
      const address = addressOf(String(typed ?? ""), searching());
      return address ? load(address) : Promise.resolve();
    },
    back: () => step("back"),
    forward: () => step("forward"),
    reload: () => (viewId === undefined && url !== "" ? void load(url) : step("reload")),
    stop: () => step("stop"),
    place,
    /** The view the window shows its page in, if it has one. */
    view: () => viewId,
    /** The page the window shows, by its address and title. */
    shown: () => ({ url, title }),
    status: () => ({ loading, canGoBack, canGoForward }),
    /**
     * Once the page rests: no load for `quiet` ms, or after `most` ms at the latest. What follows
     * an act (a link that loads, a form that is sent) has begun by then, or does not come.
     */
    settled(quiet = 500, most = 10000) {
      return new Promise((resolve) => {
        let rest;
        const done = () => {
          clearTimeout(rest);
          clearTimeout(limit);
          waiting.delete(look);
          resolve(undefined);
        };
        const look = () => {
          clearTimeout(rest);
          if (!loading) rest = setTimeout(done, quiet);
        };
        const limit = setTimeout(done, most);
        waiting.add(look);
        look();
      });
    },
    /** What a sleep keeps: the address. */
    kept: () => ({ url }),
    /** The window goes: so does its view. */
    close() {
      if (viewId !== undefined) void desk.call("web.close", { viewId }).catch(() => {});
      viewId = undefined;
    },
  };

  function searching() {
    return typeof search === "string" && search !== "" ? search : undefined;
  }
}

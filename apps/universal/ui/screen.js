// desk.universal's page: one universal view at a time, drawn by ctx.universal.open, under the bar
// (bar.js) that shows what Eris is drafting, the preview's choices and the notice after Apply, with
// permission for a requested preview and a retry for the view already on screen. A view
// opened again by the id it is drawn under keeps its element and data: Apply never redraws. A source
// that fails says why in words (words.js); a calendar paged to another day moves the clock its
// queries read (clock.js).
import { missingAccess } from "./access.js";
import { createBar } from "./bar.js";
import { createClock, readsClock } from "./clock.js";
import { scopeOf } from "./open.js";
import { failureText } from "./words.js";

/**
 * @typedef {import("./open.js").UniversalView} UniversalView
 * @typedef {import("../../../packages/bridge/src/index").UniversalPage} UniversalPage
 * @typedef {import("./bar.js").Choice} Choice
 * @typedef {import("./bar.js").Notice} Notice
 * @typedef {import("../../../packages/app-sdk/src/index").AppContext} AppContext
 * @typedef {import("../../../packages/app-sdk/src/index").UniversalHandle} UniversalHandle
 * @typedef {import("@endue-ai/bridge").UniversalSource} UniversalSource
 * @typedef {import("@endue-ai/bridge").Permission} Permission
 * @typedef {import("../../../packages/bridge/src/index").ViewFor} ViewFor
 * @typedef {() => Promise<void>} Retry
 * @typedef {{ readonly handle: UniversalHandle | undefined,
 *   readonly view: UniversalView | UniversalPage | undefined,
 *   readonly viewFor: ViewFor | undefined,
 *   readonly bar: ReturnType<typeof createBar>,
 *   open(view: UniversalView | UniversalPage,
 *     options: { notice?: Notice, params?: Record<string, unknown>, ask?: boolean,
 *       onBehalfOf?: string, viewFor: ViewFor }): UniversalHandle,
 *   drafting(note?: import("./bar.js").Said): void,
 *   preview(view: UniversalView | UniversalPage, note: import("./bar.js").Said,
 *     onBehalfOf: string | undefined, viewFor: ViewFor): Promise<Choice>,
 *   allow(): Promise<{ granted: boolean }>, close(id?: string): boolean, label(): void }} Screen
 */

/**
 * JSON with every object's keys in order: the same view read back from YAML compares equal.
 * @param {unknown} value
 * @returns {string}
 */
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(/** @type {any} */ (value)[k])}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

/**
 * @param {HTMLElement} host
 * @param {AppContext} ctx
 * @param {{ now?: () => number }} [options] the live clock, Date.now by default
 * @returns {Screen}
 */
export function createScreen(host, ctx, options = {}) {
  const { t } = ctx.messages;
  const doc = host.ownerDocument ?? document;
  const notice = doc.createElement("div");
  // What the view needs from the person: the warning callout, its words and the one way on.
  notice.setAttribute("class", "desk-callout notice");
  notice.setAttribute("data-tone", "warning");
  notice.setAttribute("role", "alert");
  notice.hidden = true;
  const text = doc.createElement("span");
  text.className = "desk-callout-body";
  const el = (/** @type {string} */ tag, /** @type {Record<string, string>} */ attrs) => {
    const node = doc.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    return node;
  };
  const allow = el("button", { class: "desk-btn desk-callout-action", type: "button" });
  notice.append(text, allow);
  /** The caller the drawn view was opened for, when that was not the desk (ADR 0432). */
  /** @type {string | undefined} */
  let made;
  /** The view drawn, as its calls name it (ADR 0948). @type {ViewFor | undefined} */
  let viewFor;
  /** The app that supplies the drawn view, when one does. */
  const supplier = () => (viewFor && "app" in viewFor ? viewFor.app : undefined);
  /** The drawn view saved as the person's (Apply): what it read for its opener stays drawn. */
  const kept = (/** @type {ViewFor} */ next, /** @type {{ id?: string }} */ drawnView) =>
    "id" in next && next.app === undefined && next.id === drawnView.id && supplier() === undefined;
  const bar = createBar(
    doc,
    (action) => {
      const args = action.args && typeof action.args === "object" ? action.args : {};
      const given = /** @type {Record<string, unknown>} */ (args);
      // A notice is its opener's, not the view's: its action is handed by the opener.
      const view = { by: made ?? ctx.appId };
      void ctx.commands.run(action.command, given, made ? { onBehalfOf: made, view } : { view });
    },
    t,
  );
  /** The notice's sentence and the failures worded for the views drawn: said again on a change. */
  let noticeId = "";
  const worded = new WeakMap();
  // What shows while Eris drafts and nothing is drawn yet: rows of the shape to come.
  const ghost = doc.createElement("div");
  ghost.className = "ghost";
  ghost.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 4; i++) ghost.append(doc.createElement("span"));
  ghost.hidden = true;
  host.append(notice, bar.element, ghost);
  /** @type {UniversalHandle | undefined} */
  let handle;
  /** @type {UniversalView | UniversalPage | undefined} */
  let view;
  /** @type {Permission | undefined} */
  let needed;
  /** @type {Retry | undefined} */
  let retryNeeded;
  let generation = 0;
  let ask = false;
  /** @type {Map<string, Set<Retry> | null>} */
  const attempts = new Map();
  let requests = Promise.resolve();
  /** The params the drawn view was opened with. @type {Record<string, unknown>} */
  let params = {};
  const clock = createClock(options.now);
  const mainSource = () => (view && !("sections" in view) ? view.source : undefined);

  /** The drawn views, each with the source it reads: the view, or a page's sections in order. */
  const drawn = () => {
    if (!handle || !view) return [];
    if (!("sections" in view)) return [{ element: handle.element, source: view.source }];
    const { sections } = view;
    const elements = [...handle.element.querySelectorAll(":scope > desk-universal-view")];
    return elements.map((element, i) => ({ element, source: sections[i]?.source }));
  };
  const requestPreview = (/** @type {Permission} */ permission, /** @type {Retry} */ retry) => {
    const key = canonical(permission);
    if (attempts.has(key)) {
      attempts.get(key)?.add(retry);
      return;
    }
    const waiting = new Set([retry]);
    attempts.set(key, waiting);
    const mine = generation;
    requests = requests
      .then(async () => {
        if (generation !== mine) return;
        const answer = await ctx.perm
          .request(permission, t("screen.reason"))
          .catch(() => ({ granted: false }));
        if (generation !== mine) return;
        attempts.set(key, null);
        if (answer.granted) {
          if (needed && canonical(needed) === key) {
            needed = undefined;
            retryNeeded = undefined;
          }
          await Promise.all([...waiting].map((run) => run()));
        }
      })
      .catch(() => {});
  };
  /** @param {unknown} error @param {UniversalSource} [source] @param {Retry} [retry] */
  const failed = (error, source, retry) => {
    const refused = /** @type {{ code?: string, permission?: typeof needed }} */ (error ?? {});
    if (refused.code !== "permission_denied") {
      // The view shows the load's own message: say it in words instead.
      const raw = error instanceof Error ? error.message : undefined;
      for (const { element, source } of drawn())
        if (raw !== undefined && element.getAttribute("message") === raw) {
          worded.set(element, { error, source });
          element.setAttribute("message", failureText(error, source, t));
        }
      return;
    }
    const permission = missingAccess(error, source ?? mainSource());
    if (!permission) return;
    needed = permission;
    retryNeeded = retry;
    // A view opened for another caller reads what that caller may, and an app's view what its
    // app may: this app's Allow is no help.
    const app = supplier();
    allow.hidden = made !== undefined || app !== undefined;
    if (made === undefined && app === undefined && ask && retry) {
      requestPreview(permission, retry);
      return;
    }
    // A section refused for the app says so, not that the desk may not read it.
    if (app)
      for (const { element, source } of drawn())
        if (element.getAttribute("state") === "denied") {
          worded.set(element, { error, source, app });
          element.setAttribute("message", failureText(error, source, t, app));
        }
    noticeId = app ? "screen.supplied" : made === undefined ? "screen.needs" : "screen.mayNot";
    text.textContent = t(noticeId, { caller: made ?? "", app: app ?? "" });
    notice.hidden = false;
  };
  const settled = () => {
    host.removeAttribute("data-drafting");
    ghost.hidden = true;
  };

  /** @type {Screen} */
  const screen = {
    get handle() {
      return handle;
    },
    get view() {
      return view;
    },
    get viewFor() {
      return viewFor;
    },
    bar,
    /** The words of the page, again when the language changes. */
    label() {
      allow.textContent = t("screen.allow");
      if (noticeId) text.textContent = t(noticeId, { caller: made ?? "", app: supplier() ?? "" });
      bar.label();
      for (const { element } of drawn()) {
        const again = worded.get(element);
        if (again)
          element.setAttribute("message", failureText(again.error, again.source, t, again.app));
      }
    },
    open(next, options) {
      settled();
      const same =
        view !== undefined &&
        (next === view || canonical(next) === canonical(view)) &&
        canonical(options.params ?? {}) === canonical(params) &&
        options.onBehalfOf === made &&
        (canonical(options.viewFor) === canonical(viewFor) || kept(options.viewFor, next));
      if (handle && same) {
        ask = options.ask === true;
        if (ask && needed && retryNeeded && made === undefined) {
          notice.hidden = true;
          requestPreview(needed, retryNeeded);
        }
        if (options.notice) bar.notice(options.notice);
        else bar.hide();
        return handle;
      }
      handle?.close();
      const mine = ++generation;
      ask = options.ask === true;
      attempts.clear();
      view = next;
      params = options.params ?? {};
      needed = undefined;
      retryNeeded = undefined;
      notice.hidden = true;
      noticeId = "";
      clock.reset();
      made = options.onBehalfOf;
      viewFor = options.viewFor;
      handle = ctx.universal.open(host, next, {
        onError(error, source, retry) {
          if (mine === generation) failed(error, source, retry);
        },
        params,
        now: clock.now,
        ...(made ? { onBehalfOf: made } : {}),
        view: viewFor,
      });
      if (options.notice) bar.notice(options.notice);
      else bar.hide();
      return handle;
    },
    drafting(note) {
      host.setAttribute("data-drafting", "");
      ghost.hidden = handle !== undefined;
      bar.drafting(note ?? (() => t("bar.drafting")));
    },
    preview(next, note, onBehalfOf, viewFor) {
      screen.open(next, { ask: true, ...(onBehalfOf ? { onBehalfOf } : {}), viewFor });
      return bar.preview(note);
    },
    async allow() {
      const permission = needed ?? scopeOf(mainSource());
      if (!permission) return { granted: false };
      const mine = generation;
      const retry = retryNeeded ?? handle?.reload;
      const answer = await ctx.perm.request(permission, t("screen.reason"));
      if (answer.granted && mine === generation) {
        notice.hidden = true;
        needed = undefined;
        retryNeeded = undefined;
        await retry?.();
      }
      return { granted: answer.granted };
    },
    close(id) {
      if (id !== undefined && view?.id !== id) return false;
      settled();
      generation++;
      attempts.clear();
      handle?.close();
      handle = undefined;
      view = undefined;
      notice.hidden = true;
      noticeId = "";
      bar.hide();
      return true;
    },
  };
  allow.addEventListener("click", () => void screen.allow());
  screen.label();
  // A calendar paged to another day: the queries of its view (or page) read that day's clock.
  host.addEventListener("desk-range", (event) => {
    const { anchor } = /** @type {CustomEvent<{ anchor?: string }>} */ (event).detail ?? {};
    if (!handle || !readsClock(view) || !clock.move(String(anchor))) return;
    void handle.reload();
  });
  return screen;
}

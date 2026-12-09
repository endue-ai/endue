// What the studio does with a request: send it (with the hooks other features add before and
// after: scripts, captured values, assertions, tests), cancel it, copy it as curl, duplicate,
// rename, close, and the small things the response pane asks for (copy, save, clear).

import { curlCommand } from "./curl-config.js";
import { copyText, h } from "./dom.js";
import { EngineError } from "./engine.js";
import { ask, confirm } from "./menu.js";
import { clone, newRequest } from "./model.js";
import { isReadRequest, READ_ONLY_ERROR } from "./read-method.js";
import { followsItself, sendFollowing } from "./redirects.js";
import { markSecrets, prepare, readResponse } from "./send.js";
import { t } from "./words.js";

/**
 * @typedef {import("./studio.js").Studio} Studio
 * @typedef {import("./app.js").Tab} Tab
 * @typedef {import("./send.js").Response} Response
 * @typedef {{ before?(S: Studio, tab: Tab, options: { readOnly: boolean }): Promise<void> | void,
 *   prepared?(S: Studio, tab: Tab, prep: import("./curl-config.js").Prepared): Promise<void> | void,
 *   after?(S: Studio, tab: Tab, res: Response): Promise<void> | void }} SendHook
 */

/** Hooks other features add around a send, run in the order added. @type {SendHook[]} */
export const SEND_HOOKS = [];

/** A send stopped before it went out, said to the person as it is (or as `said` words it). */
export class Refused extends Error {
  plain = true;
  /** @param {string} message @param {import("./result-words.js").Said} [said] */
  constructor(message, said) {
    super(message);
    this.said = said;
  }
}

/** A response that never reached a server. @param {string} error @param {string[]} [missing] @returns {Response} */
export function failure(error, missing = []) {
  return {
    status: 0,
    reason: "",
    version: "",
    headers: [],
    body: new Uint8Array(),
    contentType: "",
    size: 0,
    headerSize: 0,
    timings: { dns: 0, tcp: 0, tls: 0, wait: 0, download: 0, redirect: 0, total: 0 },
    hops: [],
    timeline: [],
    sent: { method: "", url: "", headers: [], body: "" },
    remote: "",
    httpVersion: "",
    error,
    at: Date.now(),
    missing,
  };
}

/** The context prepare() needs for a tab: its scopes and what its folders give it. @param {Studio} S @param {Tab} tab */
export function sendContext(S, tab) {
  return {
    scopes: S.scopes(tab),
    parentAuth: S.parentAuth(tab),
    parentHeaders: S.parentHeaders(tab),
    tokenFor: tab.agent ? undefined : S.tokens?.lookup(tab),
    cookies: S.jar && !tab.agent ? (/** @type {string} */ url) => S.jar.header(url) : undefined,
  };
}

/** @param {Studio} S */
export function createActions(S) {
  const { app } = S;

  /** @param {Tab} tab */
  const send = async (tab, { readOnly = false } = {}) => {
    if (tab.running) return;
    if (!tab.req.url.trim()) {
      app.toast(t("send.noUrl"), "error");
      S.focusUrl();
      return;
    }
    const placeholder = { cancel: () => {} };
    tab.running = placeholder;
    tab.response = undefined;
    app.emit("sending", tab);
    /** @type {Response} */
    let res;
    try {
      for (const hook of SEND_HOOKS) await hook.before?.(S, tab, { readOnly });
      const context = sendContext(S, tab);
      const { prep, missing, bodyText } = prepare(tab.req, context);
      for (const hook of SEND_HOOKS) await hook.prepared?.(S, tab, prep);
      if (readOnly && !isReadRequest(prep)) throw new Refused(READ_ONLY_ERROR);
      markSecrets(prep);
      tab.sentSecrets = prep.secrets ?? [];
      if (!/^https?:\/\//i.test(prep.url))
        throw new Refused("Only http:// and https:// URLs can be sent.", { id: "send.onlyHttp" });
      if (S.filesAllowed && !(await S.filesAllowed(tab, prep)))
        throw new Refused("Not sent: the file it would send was not allowed.", {
          id: "send.fileRefused",
        });
      if (tab.running !== placeholder) return;
      tab.received = 0;
      const hooks = {
        verbose: true,
        onProgress: (/** @type {number} */ n) => {
          tab.received = n;
        },
      };
      if (followsItself(prep)) {
        const running = sendFollowing(S.engine, prep, { hooks, cookies: context.cookies });
        tab.running = running;
        const last = await running.promise;
        res = readResponse(last.run, last.prep, bodyText, missing);
        res.hops = [...last.hops, ...res.hops];
        res.timings = {
          ...res.timings,
          redirect: res.timings.redirect + last.redirectMs,
          total: res.timings.total + last.redirectMs,
        };
      } else {
        const running = S.engine.send(prep, hooks);
        tab.running = running;
        res = readResponse(await running.promise, prep, bodyText, missing);
      }
    } catch (caught) {
      const error = /** @type {any} */ (caught);
      const text = String(error?.message ?? error);
      if (error instanceof EngineError || error?.plain)
        res = { ...failure(text), said: error.said };
      else
        res = {
          ...failure(`The request could not be made: ${text}`),
          said: { id: "send.failed", params: { error: text } },
        };
    }
    tab.running = undefined;
    tab.response = res;
    for (const hook of SEND_HOOKS) {
      try {
        await hook.after?.(S, tab, res);
      } catch (error) {
        console.warn("api-studio: after-send hook failed", error);
      }
    }
    if (!res.cancelled && !tab.quiet) app.remember(tab, res);
    app.emit("sending", tab);
    app.emit("response", tab);
  };

  /** @param {Tab} tab */
  const cancel = (tab) => {
    tab.running?.cancel();
  };

  /** @param {Tab} tab */
  const copyCurl = async (tab) => {
    const { prep, missing } = prepare(tab.req, sendContext(S, tab));
    await S.copy(
      curlCommand(prep),
      missing.length ? t("copy.curlMissing", { names: missing.join(", ") }) : t("copy.curl"),
    );
  };

  /** @param {string} text @param {string} [said] */
  const copy = async (text, said = t("copy.done")) => {
    app.toast((await copyText(text)) ? said : t("copy.unavailable"), "ok");
  };

  /** @param {Tab} tab */
  const duplicate = (tab) => {
    const req = clone(tab.req);
    req.id = newRequest().id;
    req.name = t("request.copyName", { name: tab.req.name });
    app.open(req);
  };

  /** @param {Tab} tab */
  const rename = async (tab) => {
    const name = await ask(
      t("request.renameTitle"),
      t("request.renameName"),
      tab.req.name,
      t("request.rename"),
    );
    if (!name) return;
    tab.req.name = name;
    app.emit("req", { field: "name" });
  };

  /** @param {Tab} tab */
  const closeTab = async (tab) => {
    if (app.dirty(tab)) {
      const choice = await S.askUnsaved(tab);
      if (choice === undefined) return;
      if (choice === "save" && !(await S.save(tab))) return;
    }
    app.close(tab.id);
  };

  /**
   * Close every tab but `keep` (all when none is given). Each tab with unsaved changes is asked
   * about first, as closing one is (DV-02); Cancel on any of them closes nothing.
   * @param {Tab} [keep]
   */
  const closeTabs = async (keep) => {
    // The tabs are read again after each question: one opened or changed meanwhile is asked too.
    const asked = new Set();
    for (;;) {
      const tab = app.state.tabs.find((t) => t !== keep && !asked.has(t.id) && app.dirty(t));
      if (!tab) break;
      asked.add(tab.id);
      const choice = await S.askUnsaved(tab);
      if (choice === undefined) return;
      if (choice === "save" && !(await S.save(tab))) return;
    }
    // A kept tab closed meanwhile keeps nothing: every tab closes.
    app.closeOthers(keep && app.state.tabs.includes(keep) ? keep.id : undefined);
  };

  /** @param {Tab} tab */
  const clearResponse = (tab) => {
    tab.response = undefined;
    app.emit("response", tab);
  };

  /** Save the body to a file the person picks. @param {Tab} tab */
  const saveBody = async (tab) => {
    const res = tab.response;
    if (!res) return;
    const type = res.contentType.split(";")[0]?.trim() ?? "";
    const ext = /json/.test(type)
      ? "json"
      : /html/.test(type)
        ? "html"
        : /xml/.test(type)
          ? "xml"
          : (/^image\/(\w+)/.exec(type)?.[1] ?? "txt");
    const name = `${(tab.req.name || "response").replace(/[^\p{L}\p{M}\p{N}_.-]+/gu, "-").toLowerCase()}.${ext}`;
    try {
      const chosen = await S.ctx.bridge.call("dialog.save", {
        title: t("res.saveTitle"),
        suggestedName: name,
      });
      if (!chosen?.path || chosen.cancelled) return;
      let bin = "";
      for (let i = 0; i < res.body.length; i += 8192)
        bin += String.fromCharCode(...res.body.subarray(i, i + 8192));
      await S.ctx.bridge.call("fs.write", {
        path: chosen.path,
        content: btoa(bin),
        encoding: "base64",
        scope: { permission: "fs:write", paths: [chosen.path] },
      });
      app.toast(t("res.saved", { path: chosen.path }), "ok");
    } catch (error) {
      const said = String(/** @type {any} */ (error)?.message ?? error);
      app.toast(t("res.saveFailed", { error: said }), "error");
    }
  };

  /** Ask whether to save a tab before closing it: "save", "discard" or undefined to stay. @param {Tab} tab */
  const askUnsaved = async (tab) => {
    const { dialog } = await import("./menu.js");
    return dialog({
      title: t("unsaved.title"),
      body: h("p.as-dialog-text", null, t("unsaved.text", { name: tab.req.name })),
      actions: [
        { label: t("dialog.cancel"), value: () => undefined },
        { label: t("unsaved.discard"), kind: "desk-btn-danger", value: () => "discard" },
        { label: t("dialog.save"), kind: "desk-btn-primary", value: () => "save" },
      ],
    });
  };

  /** @param {import("./app.js").HistoryEntry} entry */
  const openHistory = (entry) => {
    const req = clone(entry.req);
    req.id = newRequest().id;
    app.open(req);
  };

  return {
    send,
    cancel,
    copyCurl,
    copy,
    duplicate,
    rename,
    closeTab,
    closeTabs,
    clearResponse,
    saveBody,
    askUnsaved,
    openHistory,
    confirm,
  };
}

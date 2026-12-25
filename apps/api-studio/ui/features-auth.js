// The parts of sending that keep state between requests: OAuth 2.0 tokens (fetched on demand and
// before a send when they run out), the cookie jar, a pasted curl command turned into the request,
// and the Settings dialog with curl's path, the history and the jar.

import { Refused, SEND_HOOKS } from "./actions.js";
import { effectiveAuth } from "./auth.js";
import { createJar } from "./cookies.js";
import { fromCurl } from "./curl-import.js";
import { button, h, icon } from "./dom.js";
import { dialog } from "./menu.js";
import { clone } from "./model.js";
import { createTokens } from "./oauth.js";
import { failedText } from "./result-words.js";
import { language, t } from "./words.js";

/**
 * @typedef {import("./studio.js").Studio} Studio
 * @typedef {import("./app.js").Tab} Tab
 */

export const SETTING_CURL = "endue.api-studio.curl";
export const SETTING_HISTORY = "endue.api-studio.history";

/** @param {Studio} S */
export function installAuth(S) {
  const tokens = createTokens(S);
  S.tokens = tokens;
  const jar = createJar({
    load: async () =>
      (await S.ctx.bridge.call("store.get", { key: "cookies" }).catch(() => undefined))?.value,
    save: (list) =>
      void S.ctx.bridge.call("store.set", { key: "cookies", value: list }).catch(() => {}),
  });
  S.jar = jar;

  S.fetchToken = async (/** @type {Tab} */ tab) => {
    try {
      const held = await tokens.fetchToken(tab);
      S.app.toast(
        held.expires
          ? t("oauth.gotFor", { minutes: Math.round((held.expires - Date.now()) / 60000) })
          : t("oauth.got"),
        "ok",
      );
    } catch (error) {
      S.app.toast(failedText(t("oauth.failed"), error), "error");
    }
  };

  SEND_HOOKS.unshift({
    async before(_S, tab, { readOnly }) {
      if (readOnly) {
        const { auth } = effectiveAuth(tab.req.auth, S.parentAuth(tab));
        if (auth.type === "oauth2" && !auth.oauth2?.token?.trim() && !tokens.lookup(tab)(auth))
          throw new Refused("Use the reviewed send to refresh this OAuth token first.");
        return;
      }
      try {
        await tokens.ensure(tab);
      } catch (error) {
        S.app.toast(failedText(t("oauth.refreshFailed"), error), "error");
      }
    },
    after(_S, tab, res) {
      if (res.status && tab.req.settings.cookies) jar.take(res.sent.url, res.headers);
    },
  });

  /** Turn a pasted curl command into the tab's request. @param {Tab} tab @param {string} text */
  S.importCurl = (tab, text) => {
    const parsed = fromCurl(text);
    if (!parsed) return false;
    const { req } = parsed;
    const keep = tab.ref ? { id: tab.req.id, name: tab.req.name, seq: tab.req.seq } : {};
    tab.req = { ...clone(req), ...keep };
    S.app.emit("tab");
    S.app.emit("req", { field: "url" });
    S.app.toast(
      parsed.ignored.length
        ? t("curl.importedSome", { options: parsed.ignored.join(" ") })
        : t("curl.imported"),
      "ok",
    );
    return true;
  };

  /** Ask for a curl command and open it as a new request. */
  S.pasteCurl = async () => {
    const area = /** @type {HTMLTextAreaElement} */ (
      h("textarea.desk-field.as-paste", {
        "aria-label": t("curl.command"),
        placeholder:
          "curl -X POST https://api.example.com/v1/items \\\n  -H 'Content-Type: application/json' \\\n  -d '{\"name\":\"lamp\"}'",
        spellcheck: "false",
      })
    );
    const text = await dialog({
      title: t("curl.title"),
      hint: t("curl.hint"),
      wide: true,
      body: area,
      actions: [
        { label: t("dialog.cancel"), value: () => undefined },
        { label: t("curl.import"), kind: "desk-btn-primary", value: () => area.value },
      ],
    });
    if (!text) return;
    const parsed = fromCurl(text);
    if (!parsed) {
      S.app.toast(t("curl.notCurl"), "error");
      return;
    }
    S.app.open(parsed.req);
  };
  const imports = S.importMenu;
  S.importMenu = () => [
    ...(imports?.() ?? []),
    "-",
    { label: t("curl.menu"), icon: "import", run: () => S.pasteCurl() },
  ];
  const home = S.homeActions;
  S.homeActions = () => [
    ...home(),
    {
      icon: "import",
      label: t("curl.home"),
      text: t("curl.homeHint"),
      run: () => S.pasteCurl(),
    },
  ];

  /** The jar's cookies, by domain, each removable. */
  S.showCookies = async () => {
    const box = h("div.as-jar");
    const draw = () => {
      const all = jar.all;
      const domains = [...new Set(all.map((c) => c.domain))].sort();
      box.replaceChildren(
        ...(domains.length
          ? domains.map((d) =>
              h(
                "div.as-jar-domain",
                null,
                h(
                  "div.as-jar-head",
                  null,
                  icon("globe", 14),
                  h("strong", null, d),
                  button({
                    label: t("cookies.removeDomain", { domain: d }),
                    icon: "trash",
                    hideLabel: true,
                    onClick: () => {
                      jar.clear({ domain: d });
                      draw();
                    },
                  }),
                ),
                ...all
                  .filter((c) => c.domain === d)
                  .map((c) =>
                    h(
                      "div.as-jar-row",
                      null,
                      h("code", null, c.name),
                      h("span.as-jar-value", { title: c.value }, c.value),
                      h(
                        "span.as-hint",
                        null,
                        c.expires
                          ? t("cookies.ends", {
                              at: new Date(c.expires).toLocaleString(language()),
                            })
                          : t("cookies.session"),
                      ),
                      button({
                        label: t("cookies.remove", { name: c.name }),
                        icon: "x",
                        hideLabel: true,
                        onClick: () => {
                          jar.clear({ domain: d, name: c.name });
                          draw();
                        },
                      }),
                    ),
                  ),
              ),
            )
          : [h("p.as-hint", null, t("cookies.empty"))]),
      );
    };
    draw();
    await dialog({
      title: t("cookies.title"),
      wide: true,
      body: box,
      actions: [{ label: t("cookies.done"), kind: "desk-btn-primary", value: () => true }],
    });
  };

  S.openSettings = async () => {
    const curl = /** @type {HTMLInputElement} */ (
      h("input.desk-field", {
        type: "text",
        value: S.settings.curl,
        placeholder: t("prefs.curlHint"),
        "aria-label": t("prefs.curlPath"),
      })
    );
    const history = /** @type {HTMLInputElement} */ (
      h("input.desk-check", { type: "checkbox", checked: S.settings.history })
    );
    const version = h("span.desk-hint", null, t("prefs.checking"));
    void S.engine.version().then((v) => {
      version.textContent = v ?? t("prefs.noCurl");
    });
    const clearAll = h(
      "div.desk-btns",
      null,
      button({
        label: t("prefs.cookies", { count: jar.all.length }),
        icon: "cookie",
        onClick: () => S.showCookies(),
      }),
      button({
        label: t("prefs.forgetTokens"),
        icon: "key",
        onClick: () => {
          tokens.clear();
          S.app.toast(t("prefs.tokensForgotten"), "ok");
        },
      }),
      button({
        label: t("prefs.clearRuntime"),
        icon: "broom",
        onClick: () => {
          S.clearRuntime();
          S.app.emit("env");
          S.app.toast(t("prefs.runtimeCleared"), "ok");
        },
      }),
    );
    const ok = await dialog({
      title: t("prefs.title"),
      wide: true,
      body: [
        h("label.desk-form-field", null, h("span", null, "curl"), curl, version),
        h(
          "label.desk-choice",
          null,
          history,
          h(
            "span",
            null,
            t("prefs.history"),
            h(
              "span.desk-choice-desc",
              null,
              t("prefs.historyHint", { count: S.app.state.history.length }),
            ),
          ),
        ),
        h("div.desk-form-field", null, h("span", null, t("prefs.kept")), clearAll),
      ],
      actions: [
        { label: t("dialog.cancel"), value: () => false },
        { label: t("dialog.save"), kind: "desk-btn-primary", value: () => true },
      ],
    });
    if (!ok) return;
    S.settings.curl = curl.value.trim();
    S.settings.history = history.checked;
    await S.ctx.settings?.set?.(SETTING_CURL, S.settings.curl).catch(() => {});
    await S.ctx.settings?.set?.(SETTING_HISTORY, S.settings.history).catch(() => {});
    S.app.toast(t("prefs.saved"), "ok");
  };

  return {
    async start() {
      await Promise.all([tokens.start(), jar.start()]);
      try {
        const path = await S.ctx.settings?.get?.(SETTING_CURL);
        const keep = await S.ctx.settings?.get?.(SETTING_HISTORY);
        if (typeof path === "string") S.settings.curl = path;
        if (typeof keep === "boolean") S.settings.history = keep;
      } catch {
        /* defaults */
      }
    },
  };
}

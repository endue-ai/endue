// What an assistant's action does when the person applies it: open a new request, change the one
// in front, add tests or checks to it, write its docs, or set a variable for the session. Nothing
// is saved to disk by an action; the person saves as always.

import { newRequest, pair, uid } from "./model.js";
import { paramsFromUrl, urlFromParams } from "./url.js";
import { t } from "./words.js";

/**
 * @typedef {import("./studio.js").Studio} Studio
 * @typedef {import("./app.js").Tab} Tab
 * @typedef {{ kind: string, title: string, request?: any, code?: string, checks?: { target: string, op: string, value?: string }[],
 *   markdown?: string, variable?: { name: string, value: string } }} Action
 */

/** A request from an action's description. @param {any} r */
export function requestFrom(r) {
  const req = newRequest({
    name: String(r?.name ?? t("ai.requestName")),
    method: String(r?.method ?? "GET").toUpperCase(),
    url: String(r?.url ?? ""),
  });
  for (const h of r?.headers ?? [])
    req.headers.push(pair({ key: String(h.key), value: String(h.value ?? "") }));
  req.params = paramsFromUrl(req.url, []);
  if (Array.isArray(r?.query) && r.query.length) {
    req.params = [
      ...req.params,
      ...r.query.map((/** @type {any} */ q) =>
        pair({ key: String(q.key), value: String(q.value ?? "") }),
      ),
    ];
    req.url = urlFromParams(req.url, req.params);
  }
  const mode = r?.body?.mode;
  if (mode && mode !== "none") {
    const text = String(r.body.text ?? "");
    if (mode === "graphql") {
      req.body.mode = "graphql";
      req.body.graphql.query = text;
    } else if (mode === "form") {
      req.body.mode = "form";
      req.body.form = text
        .split("&")
        .filter(Boolean)
        .map((kv) =>
          pair({
            key: decodeURIComponent(kv.split("=")[0] ?? ""),
            value: decodeURIComponent(kv.split("=").slice(1).join("=")),
          }),
        );
    } else if (mode === "json" || mode === "text" || mode === "xml") {
      req.body.mode = mode;
      req.body[mode] = text;
    }
  }
  return req;
}

/** Apply one action. Returns what says, in the page's language, what changed. @param {Studio} S @param {Tab | undefined} front @param {Action} a @returns {() => string} */
export function applyAction(S, front, a) {
  const needTab = () => {
    if (!front || front.kind) throw new Error(t("ai.openFirst"));
    return front;
  };
  switch (a.kind) {
    case "create_request": {
      S.app.open(requestFrom(a.request));
      return () => t("ai.created");
    }
    case "update_request": {
      const tab = needTab();
      const next = requestFrom({
        name: tab.req.name,
        method: a.request?.method ?? tab.req.method,
        url: a.request?.url ?? tab.req.url,
        ...a.request,
      });
      if (a.request?.method) tab.req.method = next.method;
      if (a.request?.url) {
        tab.req.url = next.url;
        tab.req.params = next.params;
      }
      if (Array.isArray(a.request?.headers))
        for (const h of next.headers)
          tab.req.headers = [
            ...tab.req.headers.filter((o) => o.key.toLowerCase() !== h.key.toLowerCase()),
            h,
          ];
      if (a.request?.body) tab.req.body = { ...tab.req.body, ...next.body, mode: next.body.mode };
      S.app.emit("tab");
      return () => t("ai.changed");
    }
    case "add_tests": {
      const tab = needTab();
      const before = tab.req.tests;
      tab.req.tests = `${tab.req.tests.trim() ? `${tab.req.tests.trimEnd()}\n\n` : ""}${String(a.code ?? "").trim()}\n`;
      tab.reqTab = "tests";
      S.app.emit("tab");
      // Applied by the person: their own, as if typed, when what it adds to is theirs too
      // (empty or allowed); added to tests that came from a file, it is asked about (trust.js).
      S.app.emit("req", { field: "tests", which: "tests", tab, before });
      return () => t("ai.testsAdded");
    }
    case "add_checks": {
      const tab = needTab();
      tab.req.asserts = [
        ...tab.req.asserts,
        ...(a.checks ?? []).map((c) => ({
          id: uid("a"),
          on: true,
          target: String(c.target),
          op: String(c.op),
          value: String(c.value ?? ""),
        })),
      ];
      tab.reqTab = "assert";
      S.app.emit("tab");
      return () => t("ai.checksAdded", { count: a.checks?.length ?? 0 });
    }
    case "write_docs": {
      const tab = needTab();
      tab.req.docs = String(a.markdown ?? "");
      tab.reqTab = "docs";
      S.app.emit("tab");
      return () => t("ai.docsWritten");
    }
    case "set_variable": {
      if (!a.variable?.name) throw new Error(t("ai.noVariable"));
      const { name } = a.variable;
      const value = String(a.variable.value ?? "");
      if (S.setRuntime && front) S.setRuntime(front, name, value);
      else S.runtime.values.set(name, value);
      S.app.emit("env");
      return () => t("ai.variableSet", { variable: `{{${name}}}` });
    }
    default:
      throw new Error(t("ai.unknownAction", { kind: a.kind }));
  }
}

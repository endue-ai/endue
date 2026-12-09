// The Vars section. A request has its own variables (the narrowest scope a file keeps) and values
// it captures from its response, each a name and where to read it: `res.body.access_token`,
// `res.headers.etag`, `$.data[0].id`. A capture into a secret of the environment in use is kept
// with the secrets; anything else lives for the session. A folder or collection has variables.

import { h, icon, phrase } from "./dom.js";
import { asText, read } from "./expr.js";
import { kvTable } from "./kv-table.js";
import { active } from "./model.js";
import { saidText } from "./result-words.js";
import { addSections, counted } from "./view-request.js";
import { t } from "./words.js";

/**
 * @typedef {import("./studio.js").Studio} Studio
 * @typedef {import("./app.js").Tab} Tab
 * @typedef {import("./send.js").Response} Response
 */

/** What each capture of a request reads from a response: name, value, or the problem. @param {Tab} tab @param {Response} res */
export function captures(tab, res) {
  return active(tab.req.vars.post).map((p) => {
    try {
      const value = read(p.value, res);
      return value === undefined
        ? { name: p.key, said: { id: "vars.notInResponse", params: { path: p.value } } }
        : { name: p.key, value: asText(value) };
    } catch (error) {
      const { message, said } = /** @type {import("./expr.js").Unreadable} */ (error);
      return { name: p.key, error: message, said };
    }
  });
}

/** @param {Studio} S @param {Tab} tab */
function drawVars(S, tab) {
  const changed = () => S.app.emit("req", { field: "vars" });
  const own = kvTable({
    rows: tab.req.vars.pre,
    scopes: () => S.scopes(tab),
    title: t(tab.kind === "group" ? "vars.title" : "vars.requestTitle"),
    keyHint: t("vars.add"),
    onChange: (rows) => {
      tab.req.vars.pre = rows;
      changed();
    },
  });
  if (tab.kind === "group")
    return {
      el: h("div.as-section", null, own.el, h("p.as-hint", null, t("vars.groupHint"))),
    };
  const caught = kvTable({
    rows: tab.req.vars.post,
    scopes: () => S.scopes(tab),
    title: t("vars.capture"),
    keyHint: t("vars.captureName"),
    valueHint: "res.body.access_token",
    valueLabel: t("vars.read"),
    onChange: (rows) => {
      tab.req.vars.post = rows;
      changed();
    },
  });
  const last = tab.lastCaptures ?? [];
  return {
    el: h(
      "div.as-section",
      null,
      own.el,
      caught.el,
      h(
        "div.as-help",
        null,
        icon("info", 14),
        h(
          "span",
          null,
          phrase("vars.captureHelp", {
            status: h("code", null, "res.status"),
            body: h("code", null, "res.body.path[0].to"),
            headers: h("code", null, "res.headers.name"),
            cookies: h("code", null, "res.cookies.name"),
            json: h("code", null, "$.json.path"),
            variable: "{{name}}",
          }),
        ),
      ),
      last.length
        ? h(
            "div.as-captured",
            null,
            h("h3", null, t("vars.lastResponse")),
            ...last.map((c) => {
              const error = c.said ? saidText(c.said) : c.error;
              return h(
                `div.as-captured-row${error ? ".is-bad" : ""}`,
                null,
                icon(error ? "alert" : "check", 14),
                h("code", null, c.name),
                h("span", null, error ?? c.value),
              );
            }),
          )
        : null,
    ),
  };
}

addSections([
  {
    id: "vars",
    label: "section.vars",
    group: true,
    badge: (tab) => counted(tab.req.vars.pre) + counted(tab.req.vars.post),
    draw: drawVars,
  },
]);

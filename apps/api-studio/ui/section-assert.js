// The Assert section: checks without code, one per row. What to read from the response (status,
// time, a header, a path in the body), an operator, and what to expect ({{variables}} allowed).
// The last response's verdict shows beside each row.

import { OPS } from "./assert.js";
import { button, h, icon } from "./dom.js";
import { uid } from "./model.js";
import { saidText } from "./result-words.js";
import { varField } from "./var-field.js";
import { addSections } from "./view-request.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").Studio} Studio @typedef {import("./app.js").Tab} Tab */

const TARGETS = [
  "res.status",
  "res.time",
  "res.size",
  "res.body",
  "res.headers.content-type",
  "$.data",
  "res.body.id",
];

/** @param {Studio} S @param {Tab} tab */
function drawAssert(S, tab) {
  const list = h("div.as-asserts");
  const changed = () => S.app.emit("req", { field: "asserts" });
  const verdicts = new Map((tab.results?.asserts ?? []).map((v) => [v.id, v]));
  const datalist = h(
    "datalist#as-assert-targets",
    null,
    ...TARGETS.map((value) => h("option", { value })),
  );

  const draw = () => {
    list.replaceChildren(
      h(
        "div.as-assert.as-assert-head",
        null,
        h("span"),
        h("span", null, t("assert.read")),
        h("span", null, t("assert.check")),
        h("span", null, t("assert.expected")),
        h("span"),
        h("span"),
      ),
      ...tab.req.asserts.map((a) => {
        const on = /** @type {HTMLInputElement} */ (
          h("input.desk-check", { type: "checkbox", checked: a.on, "aria-label": t("assert.use") })
        );
        on.addEventListener("change", () => {
          a.on = on.checked;
          changed();
        });
        const target = /** @type {HTMLInputElement} */ (
          h("input.desk-field.as-assert-target", {
            type: "text",
            value: a.target,
            list: "as-assert-targets",
            spellcheck: "false",
            "aria-label": t("assert.target"),
          })
        );
        target.addEventListener("input", () => {
          a.target = target.value;
          changed();
        });
        const op = h(
          "select.desk-field.as-assert-op",
          {
            "aria-label": t("assert.operator"),
            onChange: (/** @type {Event} */ e) => {
              a.op = /** @type {HTMLSelectElement} */ (e.target).value;
              changed();
              draw();
            },
          },
          ...OPS.map(([id, , sign]) =>
            h("option", { value: id, selected: a.op === id }, sign ?? t(`assert.op.${id}`)),
          ),
        );
        const takes = OPS.find(([id]) => id === a.op)?.[1] ?? true;
        const value = takes
          ? varField({
              value: a.value,
              label: t("assert.expected"),
              placeholder: "200",
              scopes: () => S.scopes(tab),
              className: "as-assert-value",
              onChange: (v) => {
                a.value = v;
                changed();
              },
            }).el
          : h("span.as-hint.as-assert-none", null, "—");
        const verdict = verdicts.get(a.id);
        return h(
          `div.as-assert${a.on ? "" : ".is-off"}`,
          null,
          on,
          target,
          op,
          value,
          verdict
            ? h(
                `span.as-verdict.${verdict.ok ? "is-ok" : "is-bad"}`,
                { title: saidText(verdict.said) },
                icon(verdict.ok ? "check" : "x", 14),
              )
            : h("span.as-verdict"),
          button({
            label: t("kv.remove"),
            icon: "x",
            hideLabel: true,
            kind: "kv-remove",
            onClick: () => {
              tab.req.asserts = tab.req.asserts.filter((x) => x !== a);
              changed();
              draw();
            },
          }),
        );
      }),
    );
  };
  draw();
  const add = (
    /** @type {string} */ target,
    /** @type {string} */ op,
    /** @type {string} */ value,
  ) => {
    tab.req.asserts = [...tab.req.asserts, { id: uid("a"), on: true, target, op, value }];
    changed();
    draw();
  };
  return {
    el: h(
      "div.as-section",
      null,
      datalist,
      h("div.kv-bar", null, h("span.kv-title", null, t("assert.title"))),
      list,
      h(
        "div.as-assert-add",
        null,
        button({
          label: t("assert.add"),
          icon: "plus",
          onClick: () => add("res.status", "eq", "200"),
        }),
        button({
          label: t("assert.add.ok"),
          kind: "desk-btn-quiet",
          onClick: () => add("res.status", "lt", "300"),
        }),
        button({
          label: t("assert.add.fast"),
          kind: "desk-btn-quiet",
          onClick: () => add("res.time", "lt", "500"),
        }),
        button({
          label: t("assert.add.json"),
          kind: "desk-btn-quiet",
          onClick: () => add("res.headers.content-type", "contains", "json"),
        }),
      ),
    ),
  };
}

addSections([
  {
    id: "assert",
    label: "section.assert",
    badge: (tab) => tab.req.asserts.filter((a) => a.on).length,
    draw: drawAssert,
  },
]);

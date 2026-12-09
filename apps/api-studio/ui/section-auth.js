// The Auth section: the kind of auth and its fields. "Inherit" says whose auth the request takes;
// secrets are hidden until the field is focused; OAuth 2.0 can fetch its token here.

import { AUTH_FIELDS, AUTH_TYPES, effectiveAuth, getPath, setPath } from "./auth.js";
import { button, h, icon, phrase } from "./dom.js";
import { varField } from "./var-field.js";
import { addSections } from "./view-request.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").Studio} Studio @typedef {import("./app.js").Tab} Tab */

const OAUTH_FIELDS = [
  { key: "oauth2.tokenUrl", label: "auth.tokenUrl", placeholder: "{{baseUrl}}/oauth/token" },
  { key: "oauth2.clientId", label: "auth.clientId" },
  { key: "oauth2.clientSecret", label: "auth.clientSecret", secret: true },
  { key: "oauth2.scope", label: "auth.scope", placeholder: "read write" },
];
const OAUTH_PASSWORD = [
  { key: "oauth2.username", label: "auth.username" },
  { key: "oauth2.password", label: "auth.password", secret: true },
];

/** @param {Studio} S @param {Tab} tab */
function drawAuth(S, tab) {
  const auth = tab.req.auth;
  const root = h("div.as-section.as-auth");
  const redraw = () => root.replaceWith(drawAuth(S, tab).el);
  const select = h(
    "select.desk-field.as-auth-type",
    {
      "aria-label": t("auth.type"),
      onChange: (/** @type {Event} */ e) => {
        auth.type = /** @type {any} */ (/** @type {HTMLSelectElement} */ (e.target).value);
        S.app.emit("req", { field: "auth" });
        redraw();
      },
    },
    ...AUTH_TYPES.map((value) =>
      h("option", { value, selected: auth.type === value }, t(`auth.type.${value}`)),
    ),
  );
  root.append(h("div.as-auth-top", null, h("label.as-field-label", null, t("auth.kind")), select));

  /** @param {import("./auth.js").AuthField} f */
  const field = (f) =>
    h(
      "label.as-form-row",
      null,
      h("span.as-field-label", null, t(f.label)),
      varField({
        value: getPath(auth, f.key),
        label: t(f.label),
        placeholder: f.hint ? t(f.hint) : (f.placeholder ?? ""),
        secret: f.secret,
        scopes: () => S.scopes(tab),
        onChange: (v) => {
          setPath(auth, f.key, v);
          S.app.emit("req", { field: "auth" });
        },
      }).el,
    );

  if (auth.type === "inherit") {
    const { auth: used, from } = effectiveAuth(auth, S.parentAuth(tab));
    const owner = S.parentNames(tab)[from] ?? "";
    root.append(
      h(
        "div.as-note",
        null,
        icon("info", 15),
        used.type === "none"
          ? h("span", null, t("auth.inheritsNone"))
          : h(
              "span",
              null,
              phrase("auth.inherits", {
                type: h("strong", null, t(`auth.type.${used.type}`)),
                owner: h("strong", null, owner || t("auth.parent")),
              }),
            ),
      ),
    );
  } else if (auth.type === "none") {
    root.append(h("div.as-note", null, icon("info", 15), h("span", null, t("auth.noCredentials"))));
  } else if (auth.type === "apikey") {
    if (!auth.apikey) auth.apikey = { key: "", value: "", in: "header" };
    const where = h(
      "select.desk-field",
      {
        "aria-label": t("auth.addTo"),
        onChange: (/** @type {Event} */ e) => {
          if (auth.apikey)
            auth.apikey.in =
              /** @type {HTMLSelectElement} */ (e.target).value === "query" ? "query" : "header";
          S.app.emit("req", { field: "auth" });
        },
      },
      h("option", { value: "header", selected: auth.apikey.in !== "query" }, t("auth.inHeader")),
      h("option", { value: "query", selected: auth.apikey.in === "query" }, t("auth.inQuery")),
    );
    root.append(
      field({ key: "apikey.key", label: "auth.key", placeholder: "X-Api-Key" }),
      field({ key: "apikey.value", label: "auth.value", secret: true, placeholder: "{{apiKey}}" }),
      h("label.as-form-row", null, h("span.as-field-label", null, t("auth.addTo")), where),
    );
  } else if (auth.type === "oauth2") {
    if (!auth.oauth2)
      auth.oauth2 = { grant: "client_credentials", tokenUrl: "", clientId: "", clientSecret: "" };
    const o = auth.oauth2;
    const grant = h(
      "select.desk-field",
      {
        "aria-label": t("auth.grant"),
        onChange: (/** @type {Event} */ e) => {
          o.grant =
            /** @type {HTMLSelectElement} */ (e.target).value === "password"
              ? "password"
              : "client_credentials";
          S.app.emit("req", { field: "auth" });
          redraw();
        },
      },
      h(
        "option",
        { value: "client_credentials", selected: o.grant !== "password" },
        t("auth.grant.client"),
      ),
      h(
        "option",
        { value: "password", selected: o.grant === "password" },
        t("auth.grant.password"),
      ),
    );
    const state = h("div.as-token-state");
    const drawState = () => {
      const held = S.tokens?.heldFor(tab);
      const has = !!(o.token || held);
      const expires = o.token ? undefined : held?.expires;
      const left = expires ? Math.round((expires - Date.now()) / 60000) : undefined;
      state.replaceChildren(
        has ? icon("check", 14) : icon("info", 14),
        h(
          "span",
          null,
          !has
            ? t("auth.noToken")
            : left === undefined
              ? t("auth.tokenHeld")
              : left > 0
                ? t("auth.tokenExpires", { minutes: left })
                : t("auth.tokenExpired"),
        ),
      );
      state.classList.toggle("is-ok", has && (left === undefined || left > 0));
    };
    drawState();
    root.append(
      h("label.as-form-row", null, h("span.as-field-label", null, t("auth.grant")), grant),
      ...OAUTH_FIELDS.map(field),
      ...(o.grant === "password" ? OAUTH_PASSWORD.map(field) : []),
      h(
        "div.as-form-row.as-token-row",
        null,
        h("span.as-field-label", null, t("auth.accessToken")),
        h(
          "div.as-token",
          null,
          state,
          button({
            label: t("auth.getToken"),
            icon: "key",
            kind: "desk-btn-primary",
            onClick: async () => {
              await S.fetchToken(tab);
              redraw();
            },
          }),
        ),
      ),
      field({
        key: "oauth2.token",
        label: "auth.token",
        secret: true,
        hint: "auth.tokenHint",
      }),
    );
  } else {
    for (const f of AUTH_FIELDS[auth.type] ?? []) root.append(field(f));
    if (auth.type === "digest" || auth.type === "ntlm" || auth.type === "awsv4")
      root.append(
        h("p.as-hint", null, t(auth.type === "awsv4" ? "auth.awsHint" : "auth.challengeHint")),
      );
  }
  return { el: root };
}

addSections([
  {
    id: "auth",
    label: "section.auth",
    group: true,
    badge: (tab) => tab.req.auth.type !== "inherit" && tab.req.auth.type !== "none",
    draw: drawAuth,
  },
]);

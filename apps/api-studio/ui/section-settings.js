// The Settings section: how this one request is sent. Redirects, TLS checks, the timeout, the
// HTTP version, compression, URL encoding and the cookie jar.

import { h } from "./dom.js";
import { defaultSettings } from "./model.js";
import { addSections } from "./view-request.js";
import { t } from "./words.js";

/** @typedef {import("./studio.js").Studio} Studio @typedef {import("./app.js").Tab} Tab */

/** @param {Studio} S @param {Tab} tab */
function drawSettings(S, tab) {
  const s = tab.req.settings;
  const changed = () => S.app.emit("req", { field: "settings" });
  /** @param {string} key */
  const about = (key) =>
    h(
      "span.desk-setting-text",
      null,
      t(`settings.${key}`),
      h("span.desk-hint", null, t(`settings.${key}.hint`)),
    );
  /** @param {keyof typeof s} key */
  const toggle = (key) => {
    const input = /** @type {HTMLInputElement} */ (
      h("input.desk-check", { type: "checkbox", role: "switch", checked: s[key] === true })
    );
    input.addEventListener("change", () => {
      /** @type {any} */ (s)[key] = input.checked;
      changed();
    });
    return h("label.desk-setting", null, about(key), input);
  };
  /** @param {"maxRedirects" | "timeoutMs"} key @param {number} min @param {number} max */
  const number = (key, min, max) => {
    const input = /** @type {HTMLInputElement} */ (
      h("input.desk-field.as-number", {
        type: "number",
        min,
        max,
        value: String(key === "timeoutMs" ? s.timeoutMs : s.maxRedirects),
        "aria-label": t(`settings.${key}`),
      })
    );
    input.addEventListener("input", () => {
      const n = Math.max(min, Math.min(max, Math.round(Number(input.value) || 0)));
      s[key] = n;
      changed();
    });
    return h("label.desk-setting", null, about(key), input);
  };
  const version = h(
    "select.desk-field",
    {
      "aria-label": t("settings.httpVersion"),
      onChange: (/** @type {Event} */ e) => {
        s.httpVersion = /** @type {any} */ (/** @type {HTMLSelectElement} */ (e.target).value);
        changed();
      },
    },
    ...[
      ["auto", t("settings.automatic")],
      ["1.1", "HTTP/1.1"],
      ["2", "HTTP/2"],
      ["3", t("settings.http3")],
    ].map(([v, label]) => h("option", { value: v, selected: s.httpVersion === v }, label)),
  );
  const reset = h(
    "button.desk-btn.desk-btn-quiet",
    {
      type: "button",
      onClick: () => {
        tab.req.settings = defaultSettings();
        changed();
        root.replaceWith(drawSettings(S, tab).el);
      },
    },
    t("settings.reset"),
  );
  const root = h(
    "div.as-section.as-settings",
    null,
    toggle("followRedirects"),
    number("maxRedirects", 0, 50),
    toggle("verifyTls"),
    number("timeoutMs", 0, 600000),
    h("label.desk-setting", null, about("httpVersion"), version),
    toggle("decompress"),
    toggle("encodeUrl"),
    toggle("cookies"),
    h("div.as-setting-foot", null, reset),
  );
  return { el: root };
}

addSections([{ id: "settings", label: "section.settings", draw: drawSettings }]);

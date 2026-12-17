// The Shortcuts page (ADR 0640): a hairline row per shortcut with its switch, and for a chosen one
// its tier, the person's words and Try. Every change goes to the handlers; the page draws what they
// hand back. Names and words are the person's own text, so they go in as text, never markup.

/**
 * @typedef {import("./shortcuts.js").Row} Row
 * @typedef {import("./shortcuts.js").T} T
 * @typedef {{ choose(id: string, on: boolean): unknown, tier(id: string, tier: string): unknown,
 *   phrases(id: string, text: string): unknown, try(id: string): unknown, refresh(): unknown }} Handlers
 */

/** Put the catalog's words into the page's labelled parts. */
export function label(/** @type {Document} */ doc, /** @type {T} */ t) {
  doc.title = t("title");
  for (const node of doc.querySelectorAll("[data-t]"))
    node.textContent = t(/** @type {string} */ (node.getAttribute("data-t")));
}

/**
 * @param {Document} doc
 * @param {Handlers} on
 * @param {T} t
 */
export function createView(doc, on, t) {
  const list = /** @type {HTMLUListElement} */ (doc.getElementById("shortcuts"));
  const empty = /** @type {HTMLElement} */ (doc.getElementById("empty"));
  const unsupported = /** @type {HTMLElement} */ (doc.getElementById("unsupported"));
  const loading = /** @type {HTMLElement} */ (doc.getElementById("loading"));
  const status = /** @type {HTMLElement} */ (doc.getElementById("status"));
  for (const id of ["refresh", "empty-refresh"])
    doc.getElementById(id)?.addEventListener("click", () => void on.refresh());

  const make = (/** @type {string} */ tag, /** @type {string} */ className = "") => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    return node;
  };

  /** One field with its visible label. */
  const field = (/** @type {string} */ words, /** @type {HTMLElement} */ control) => {
    const wrap = make("label", "field");
    const text = make("span", "desk-muted");
    text.textContent = words;
    wrap.append(text, control);
    return wrap;
  };

  function row(/** @type {Row} */ shortcut) {
    const item = make("li", "desk-list-row");
    const check = /** @type {HTMLInputElement} */ (make("input", "desk-check"));
    check.type = "checkbox";
    check.checked = shortcut.on;
    check.setAttribute("aria-label", `${t("row.on")}: ${shortcut.name}`);
    check.addEventListener("change", () => void on.choose(shortcut.id, check.checked));
    const lead = make("span", "desk-list-lead");
    lead.append(check);
    const text = make("div", "desk-list-text");
    const title = make("span", "desk-list-title");
    title.textContent = shortcut.name;
    text.append(title);
    item.append(lead, text);
    if (!shortcut.on) return item;

    const tier = /** @type {HTMLSelectElement} */ (make("select", "desk-field"));
    for (const value of ["ask", "now"]) {
      const option = /** @type {HTMLOptionElement} */ (make("option"));
      option.value = value;
      option.textContent = t(`tier.${value}`);
      option.selected = shortcut.tier === value;
      tier.append(option);
    }
    tier.addEventListener("change", () => void on.tier(shortcut.id, tier.value));
    const words = /** @type {HTMLInputElement} */ (make("input", "desk-field"));
    words.type = "text";
    words.value = shortcut.phrases.join(", ");
    words.placeholder = t("row.phrases.example");
    words.addEventListener("change", () => void on.phrases(shortcut.id, words.value));
    const fields = make("div", "fields");
    fields.append(field(t("row.tier"), tier), field(t("row.phrases"), words));
    text.append(fields);
    const meta = make("div", "desk-list-meta");
    const run = make("button", "desk-btn");
    run.setAttribute("type", "button");
    run.textContent = t("row.try");
    run.addEventListener("click", () => void on.try(shortcut.id));
    meta.append(run);
    item.append(meta);
    return item;
  }

  return {
    rows(/** @type {Row[]} */ rows) {
      unsupported.hidden = true;
      list.replaceChildren(...rows.map(row));
      list.hidden = rows.length === 0;
      empty.hidden = rows.length > 0;
    },
    unsupported() {
      unsupported.hidden = false;
      list.hidden = true;
      empty.hidden = true;
      doc.getElementById("refresh")?.setAttribute("hidden", "");
    },
    loading(/** @type {boolean} */ on) {
      loading.hidden = !on;
    },
    status(/** @type {string} */ words, failed = false) {
      status.textContent = words;
      status.className = failed ? "desk-error" : "desk-muted";
      status.setAttribute("role", failed ? "alert" : "status");
    },
  };
}

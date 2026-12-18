// The connect card on the page (#1720, connect.js): the ways to connect, the Mac's Mail first with
// Recommended, then each other mail connector and a last row for those not installed yet; under
// them what went wrong and what Today does with the mail; beside them a faint list of how the
// mailbox will look. While it shows, the page's three columns step aside (`body[data-connect]`).

/**
 * @typedef {import("./connect.js").ConnectModel} ConnectModel
 * @typedef {import("./connect.js").Way} Way
 * @typedef {(key: string, values?: Record<string, string | number>) => string} Say
 */

/**
 * @param {Document} doc
 * @param {{ connect(id: string): void, settings(): void }} on
 * @param {{ t: Say, language(): string }} words
 */
export function createConnectView(doc, on, { t, language }) {
  const section = /** @type {HTMLElement} */ (doc.getElementById("connect"));
  const make = (/** @type {string} */ tag, /** @type {string} */ className, text = "") => {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  };
  const icon = (/** @type {string} */ name) => {
    const el = doc.createElement("desk-icon");
    el.setAttribute("name", name);
    return el;
  };

  /** One way: its icon, its name (Recommended for the Mac's Mail), its line and its button. */
  const row = (
    /** @type {{ key: string, icon: string, name: string, hint: string, button: string,
     *   primary: boolean, recommended?: boolean, busy?: boolean, press(): void }} */ way,
  ) => {
    const li = make("li", "connect-way");
    li.dataset.way = way.key;
    if (way.recommended) li.dataset.recommended = "";
    const text = make("div", "connect-way-text");
    const name = make("strong", "", way.name);
    if (way.recommended) name.append(" ", make("span", "desk-badge", t("connect.recommended")));
    text.append(name, make("span", "connect-way-hint", way.hint));
    const button = make(
      "button",
      `desk-btn ${way.primary ? "desk-btn-primary" : "desk-btn-secondary"}`,
      way.busy ? t("connect.connecting") : way.button,
    );
    button.setAttribute("type", "button");
    if (way.busy) button.setAttribute("aria-busy", "true");
    button.addEventListener("click", way.press);
    li.append(make("span", "connect-way-icon"), text, button);
    /** @type {HTMLElement} */ (li.firstElementChild).append(icon(way.icon));
    return li;
  };

  /** The faint list's rows: a sample sender, when it came, and its subject. */
  const samples = () => {
    const before = new Intl.DateTimeFormat(language(), { month: "short", day: "numeric" }).format(
      Date.now() - 2 * 86_400_000,
    );
    const yesterday = t("connect.sample.yesterday");
    return [
      [t("connect.sample.1.from"), "09:12", t("connect.sample.1.subject")],
      [t("connect.sample.2.from"), "08:40", t("connect.sample.2.subject")],
      [t("connect.sample.3.from"), yesterday, t("connect.sample.3.subject")],
      [t("connect.sample.4.from"), yesterday, t("connect.sample.4.subject")],
      [t("connect.sample.5.from"), before, t("connect.sample.5.subject")],
    ];
  };

  const preview = () => {
    const aside = make("aside", "connect-preview");
    aside.setAttribute("aria-hidden", "true");
    const list = make("ul", "connect-preview-list");
    for (const [from = "", at = "", subject = ""] of samples()) {
      const li = make("li", "connect-preview-row");
      li.append(make("strong", "", from), make("time", "", at), make("span", "", subject));
      list.append(li);
    }
    aside.append(make("p", "connect-preview-title", t("connect.preview")), list);
    return aside;
  };

  return {
    /** Show the card for `model`, or the mailbox again with none. */
    show(/** @type {ConnectModel | null} */ model) {
      doc.body.toggleAttribute("data-connect", model !== null);
      section.hidden = model === null;
      if (!model) {
        section.replaceChildren();
        return;
      }
      const ways = make("div", "connect-ways");
      const title = make("h2", "", t("connect.title"));
      title.id = "connect-title";
      const list = make("ul", "connect-list");
      for (const way of model.ways) {
        const [name, hint, button] = way.mac
          ? [t("connect.mac"), t("connect.macHint"), t("connect.button")]
          : way.endue
            ? [t("connect.endue"), t("connect.endueHint"), t("connect.endueButton")]
            : [way.title, t("connect.otherHint"), t("connect.inSettings")];
        list.append(
          row({
            key: way.id,
            icon: way.mac ? "monitor" : way.endue ? "cloud" : "mail",
            name,
            hint,
            button,
            primary: way.mac,
            recommended: way.mac,
            busy: model.busy === way.id,
            press: () => on.connect(way.id),
          }),
        );
      }
      list.append(
        row({
          key: "more",
          icon: "plus",
          name: t("connect.more"),
          hint: t("connect.moreHint"),
          button: t("connect.openSettings"),
          primary: false,
          press: () => on.settings(),
        }),
      );
      const said = make("p", "connect-said desk-error", model.said);
      said.setAttribute("role", "alert");
      said.hidden = model.said === "";
      const today = make("p", "connect-today");
      today.append(icon("sparkle"), make("span", "", t("connect.today")));
      ways.append(title, make("p", "connect-lead", t("connect.lead")), list, said, today);
      section.replaceChildren(ways, preview());
    },
  };
}

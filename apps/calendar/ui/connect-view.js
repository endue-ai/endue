// The ways in on the page (connect.js): a title, a line, and a card each for the Mac's Calendar
// (Recommended, the one filled button), a calendar file and a new calendar; under them what went
// wrong with a connect. It is drawn in one element the view puts in the place of the grid while
// nothing is open, in the shape Mail's ways in have (apps/mail/ui/connect-view.js).
import { errorPanel } from "@endue-ai/ui";

/**
 * @typedef {import("./connect.js").ConnectModel} ConnectModel
 * @typedef {(key: string, values?: Record<string, string | number>) => string} Say
 */

/**
 * @param {Document} doc
 * @param {{ connect(): void, pick(): void, make(): void }} on
 * @param {Say} t
 */
export function createConnectView(doc, on, t) {
  const root = doc.createElement("section");
  root.className = "cal-connect";
  root.setAttribute("aria-labelledby", "cal-connect-title");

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

  /** One way: its icon, its name (Recommended beside the Mac's), its line and its button. */
  const row = (
    /** @type {{ key: string, icon: string, name: string, hint: string, button?: string,
     *   primary?: boolean, recommended?: boolean, busy?: boolean, press?(): void }} */ way,
  ) => {
    const li = make("li", "cal-way");
    li.dataset.way = way.key;
    if (way.recommended) li.dataset.recommended = "";
    const text = make("div", "cal-way-text");
    const name = make("strong", "", way.name);
    if (way.recommended) name.append(" ", make("span", "desk-badge", t("connect.recommended")));
    text.append(name, make("span", "cal-way-hint", way.hint));
    const face = make("span", "cal-way-icon");
    face.append(icon(way.icon));
    li.append(face, text);
    if (way.button && way.press) {
      const button = make("button", "desk-btn", way.busy ? t("connect.connecting") : way.button);
      // One way is in front, and its button filled.
      if (way.primary) button.classList.add("desk-btn-primary");
      button.setAttribute("type", "button");
      if (way.busy) button.setAttribute("aria-busy", "true");
      button.addEventListener("click", way.press);
      li.append(button);
    }
    return li;
  };

  return {
    /** The element the view shows while nothing is open. */
    root,
    /** Draw the ways for `model`. The button that had the focus keeps it. */
    show(/** @type {ConnectModel} */ model) {
      const held = /** @type {HTMLElement | null} */ (
        root.contains(doc.activeElement) ? doc.activeElement : null
      )?.closest("[data-way]");
      const title = make("h2", "", t("connect.title"));
      title.id = "cal-connect-title";
      const list = make("ul", "cal-ways");
      if (model.mac === "connect")
        list.append(
          row({
            key: "mac",
            icon: "monitor",
            name: t("connect.mac"),
            hint: t("connect.macHint"),
            button: t("connect.button"),
            primary: true,
            recommended: true,
            busy: model.busy,
            press: on.connect,
          }),
        );
      // Connected, and it brought nothing: the card says so, and has nothing left to press.
      if (model.mac === "connected")
        list.append(
          row({ key: "mac", icon: "monitor", name: t("connect.mac"), hint: t("connect.macEmpty") }),
        );
      list.append(
        row({
          key: "file",
          icon: "file",
          name: t("connect.file"),
          hint: t("connect.fileHint"),
          button: t("connect.fileButton"),
          press: on.pick,
        }),
        row({
          key: "new",
          icon: "plus",
          name: t("connect.new"),
          hint: t("connect.newHint"),
          button: t("connect.newButton"),
          // With no Mac's Calendar left to connect, a calendar of one's own is the way in front.
          primary: model.mac !== "connect",
          press: on.make,
        }),
      );
      root.replaceChildren(title, make("p", "cal-connect-lead", t("connect.lead")), list);
      if (model.failure) root.append(errorPanel(doc, model.failure));
      const way = held?.getAttribute("data-way");
      if (way)
        /** @type {HTMLElement | null} */ (
          root.querySelector(`[data-way="${way}"] button`)
        )?.focus();
    },
  };
}

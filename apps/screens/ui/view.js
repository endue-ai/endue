// The Screen Sharing page: the toolbar (the computer, its state, View only, Fit, Disconnect), the
// kept computers and the form that adds one, the screen noVNC draws into, and the two questions a
// connection may ask (questions.js). Text only through textContent; the look from the theme's
// --desk-* tokens.
import { showFieldError, showStatus } from "@endue-ai/ui";
import { addressOf } from "./computers.js";
import { createQuestions } from "./questions.js";
import { Failure, statusOf } from "./words.js";

/**
 * @typedef {import("./computers.js").Computer} Computer
 * @typedef {import("./session.js").State} State
 * @typedef {{
 *   connect(raw: { name?: string, host?: string, port?: string, username?: string, id?: string }): unknown,
 *   remove(id: string): unknown,
 *   disconnect(): unknown,
 *   viewOnly(on: boolean): unknown,
 *   fit(on: boolean): unknown,
 * }} Actions
 */

/** The field of the form that an error is about: the line under it says so. */
const FIELDS = new Map([
  ["error.notHost", "host"],
  ["error.notPort", "port"],
]);

/**
 * @param {Document} doc
 * @param {Actions} actions
 * @param {import("./words.js").Say} t
 */
export function createView(doc, actions, t) {
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const home = byId("home");
  const screen = byId("screen");
  const list = byId("computers");
  const empty = byId("empty");
  const form = /** @type {HTMLFormElement} */ (byId("add"));
  const status = byId("status");
  const title = byId("title");
  const stateText = byId("state");
  const viewOnly = byId("view-only");
  const fit = byId("fit");
  const disconnect = byId("disconnect");
  const questions = createQuestions(doc, t);
  const field = (/** @type {HTMLFormElement} */ f, /** @type {string} */ name) =>
    /** @type {HTMLInputElement} */ (f.elements.namedItem(name));
  /**
   * What the toolbar and the status line say, kept to be worded again when the language changes.
   * @type {{ state: State | null, computer: Computer | null, status: unknown }}
   */
  const shown = { state: null, computer: null, status: "" };
  const stateWords = (/** @type {State} */ state) =>
    state.id ? t(state.id, state.params) : state.detail;
  /** The error under a field, while the form is on screen. @returns {Failure | undefined} */
  const wrong = () => {
    const { status: error } = shown;
    return error instanceof Failure && FIELDS.has(error.id) && !home.hidden ? error : undefined;
  };
  /**
   * What went wrong last, or how the last session ended: under its field, or in the status line.
   * While a screen is shown the toolbar says how it goes.
   */
  const say = () => {
    const { status: error, state } = shown;
    const inField = wrong();
    for (const [id, name] of FIELDS)
      showFieldError(
        field(form, name),
        byId(`${name}-error`),
        inField?.id === id ? t(id, inField.params) : null,
      );
    if (inField) showStatus(status, "");
    else if (error !== "") showStatus(status, statusOf(t, error));
    else showStatus(status, state?.phase === "ended" ? statusOf(t, state) : "");
  };
  const draw = () => {
    const { state, computer } = shown;
    if (state && computer) {
      const live = state.phase !== "ended";
      title.textContent = live ? (state.desktop ?? computer.name) : t("title");
      stateText.textContent = live ? stateWords(state) : t("home.desc");
    } else {
      title.textContent = t("title");
      stateText.textContent = t("home.desc");
    }
    say();
    for (const drop of doc.querySelectorAll(".computer-remove")) {
      drop.textContent = t("computer.remove");
      drop.setAttribute(
        "aria-label",
        t("computer.removeNamed", { name: drop.getAttribute("data-name") ?? "" }),
      );
    }
  };

  /** Run an action; what goes wrong is said in the status line by the action itself. */
  const run = (/** @type {() => unknown} */ act) => {
    void Promise.resolve()
      .then(act)
      .catch(() => {});
  };
  const pressed = (/** @type {HTMLElement} */ button) =>
    button.getAttribute("aria-pressed") === "true";
  const press = (/** @type {HTMLElement} */ button, /** @type {boolean} */ on) =>
    button.setAttribute("aria-pressed", String(on));

  form.addEventListener("input", () => {
    if (wrong()) shown.status = "";
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    run(() =>
      actions.connect({
        host: field(form, "host").value,
        name: field(form, "name").value,
        port: field(form, "port").value,
        username: field(form, "username").value,
      }),
    );
  });
  viewOnly.addEventListener("click", () => {
    press(viewOnly, !pressed(viewOnly));
    actions.viewOnly(pressed(viewOnly));
  });
  fit.addEventListener("click", () => {
    press(fit, !pressed(fit));
    actions.fit(pressed(fit));
  });
  disconnect.addEventListener("click", () => actions.disconnect());

  return {
    /** The element noVNC draws the remote screen into. */
    screen,

    /** @param {Computer[]} computers */
    computers(computers) {
      empty.hidden = computers.length > 0;
      list.replaceChildren(
        ...computers.map((computer) => {
          const row = doc.createElement("li");
          row.className = "desk-list-row computer";
          const open = doc.createElement("button");
          open.type = "button";
          open.className = "desk-row desk-list-text computer-open";
          open.dataset.computer = computer.id;
          const name = doc.createElement("span");
          name.className = "computer-name";
          name.textContent = computer.name;
          const where = doc.createElement("span");
          where.className = "computer-address";
          where.textContent = computer.username
            ? `${computer.username} @ ${addressOf(computer)}`
            : addressOf(computer);
          open.append(name, where);
          open.addEventListener("click", () => run(() => actions.connect(computer)));
          const drop = doc.createElement("button");
          drop.type = "button";
          drop.className = "desk-btn desk-btn-quiet computer-remove";
          drop.setAttribute("data-name", computer.name);
          drop.textContent = t("computer.remove");
          drop.setAttribute("aria-label", t("computer.removeNamed", { name: computer.name }));
          drop.addEventListener("click", () => run(() => actions.remove(computer.id)));
          row.append(open, drop);
          return row;
        }),
      );
    },

    /** What the session is doing: the screen while it lives, the list once it has ended. */
    phase(/** @type {State} */ state, /** @type {Computer} */ computer) {
      const live = state.phase !== "ended";
      home.hidden = live;
      screen.hidden = !live;
      shown.state = state;
      shown.computer = computer;
      shown.status = "";
      title.textContent = live ? (state.desktop ?? computer.name) : t("title");
      stateText.textContent = live ? stateWords(state) : t("home.desc");
      for (const button of [viewOnly, fit, disconnect]) button.hidden = !live;
      if (!live) questions.stop();
      say();
    },

    /** The toggles as a new session starts. */
    toggles(/** @type {{ viewOnly: boolean, fit: boolean }} */ on) {
      press(viewOnly, on.viewOnly);
      press(fit, on.fit);
    },

    /** Put a computer, or what a command gave, in the form, and focus it. */
    fill(
      /** @type {{ host?: string, name?: string, port?: number, username?: string }} */ raw = {},
    ) {
      field(form, "host").value = raw.host ?? "";
      field(form, "name").value = raw.name ?? "";
      field(form, "port").value = raw.port === undefined ? "" : String(raw.port);
      field(form, "username").value = raw.username ?? "";
      field(form, "host").focus();
    },

    /** What went wrong, worded in the person's language. */
    status(/** @type {unknown} */ error) {
      shown.status = error;
      say();
      const about = wrong();
      if (about) field(form, FIELDS.get(about.id) ?? "").focus();
    },

    /** The language changed: the words the page drew itself are drawn again. */
    speak: draw,

    askCredentials: questions.credentials,
    askTrust: questions.trust,
  };
}

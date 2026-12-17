// The bar above a universal view: what Eris is making while she drafts, the preview's Apply, Try
// again (with what to change) and Discard, and after Apply or a save the notice with its action
// (Undo, Edit). Controls are the design system's kit classes (ADR 0090). One bar per page.

/**
 * @typedef {{ choice: "apply" } | { choice: "retry", correction?: string } | { choice: "discard" }} Choice
 * @typedef {{ title: Said, command: string, args?: unknown }} NoticeAction
 * @typedef {{ text: Said, action?: NoticeAction }} Notice
 * @typedef {string | (() => string)} Said text, or what says it in the desk's language when drawn
 */

/**
 * @param {Document} doc
 * @param {(action: NoticeAction) => void} run What a notice's action does.
 * @param {(id: string) => string} t
 */
export function createBar(doc, run, t) {
  /** @param {Said} said */
  const wording = (said) => (typeof said === "function" ? said() : said);
  /** @param {string} tag @param {Record<string, string>} attrs */
  const el = (tag, attrs) => {
    const node = doc.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    return node;
  };
  const bar = doc.createElement("div");
  bar.className = "bar";
  bar.setAttribute("role", "region");
  bar.hidden = true;
  const text = doc.createElement("span");
  text.className = "bar-text";
  text.setAttribute("role", "status");
  const buttons = doc.createElement("span");
  buttons.className = "bar-buttons";
  const change = /** @type {HTMLInputElement} */ (
    el("input", { class: "desk-field bar-change", type: "text" })
  );
  change.hidden = true;
  // While Eris drafts, the star says she is at work; the words say what she makes.
  const star = el("span", { class: "desk-star bar-star", "data-working": "true" });
  star.setAttribute("aria-hidden", "true");
  bar.append(star, text, change, buttons);
  /** @type {((choice: Choice) => void) | undefined} */
  let answer;

  /** What the bar says now, and the buttons: worded again when the language changes. */
  /** @type {Said} */
  let said = "";
  /** @type {Array<[HTMLButtonElement, Said]>} */
  let named = [];
  const label = () => {
    bar.setAttribute("aria-label", t("bar.label"));
    change.setAttribute("aria-label", t("bar.changeLabel"));
    change.placeholder = t("bar.changeHint");
    text.textContent = wording(said);
    for (const [b, name] of named) b.textContent = wording(name);
  };
  label();
  /** @param {Said} label @param {string} kind @param {() => void} onClick */
  const button = (label, kind, onClick) => {
    const b = /** @type {HTMLButtonElement} */ (
      el("button", { class: "desk-btn", type: "button" })
    );
    if (kind) b.setAttribute("class", `desk-btn desk-btn-${kind}`);
    named.push([b, label]);
    b.addEventListener("click", onClick);
    return b;
  };
  /** @param {string} mode @param {Said} next @param {HTMLButtonElement[]} shown */
  const show = (mode, next, shown) => {
    bar.setAttribute("data-mode", mode);
    said = next;
    named = named.filter(([b]) => shown.includes(b));
    label();
    change.hidden = true;
    change.value = "";
    buttons.replaceChildren(...shown);
    bar.hidden = false;
  };
  /** @param {Choice} choice */
  const choose = (choice) => {
    const done = answer;
    answer = undefined;
    done?.(choice);
  };
  change.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      const correction = change.value.trim();
      choose(correction ? { choice: "retry", correction } : { choice: "retry" });
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      change.hidden = true;
    }
  });

  return {
    element: bar,
    label,
    /** Whether a preview waits for the person. */
    get waiting() {
      return answer !== undefined;
    },
    /** @param {Said} note */
    drafting(note) {
      choose({ choice: "discard" });
      show("drafting", note, []);
    },
    /**
     * Show the preview's choices and wait for one.
     * @param {Said} note
     * @returns {Promise<Choice>}
     */
    preview(note) {
      choose({ choice: "discard" });
      const apply = button(
        () => t("bar.apply"),
        "primary",
        () => {
          apply.disabled = true;
          said = () => t("bar.saving");
          text.textContent = wording(said);
          choose({ choice: "apply" });
        },
      );
      const again = button(
        () => t("bar.again"),
        "",
        () => {
          if (change.hidden) {
            change.hidden = false;
            change.focus();
          } else {
            const correction = change.value.trim();
            choose(correction ? { choice: "retry", correction } : { choice: "retry" });
          }
        },
      );
      const discard = button(
        () => t("bar.discard"),
        "quiet",
        () => choose({ choice: "discard" }),
      );
      show("preview", note, [apply, again, discard]);
      apply.focus();
      return new Promise((resolve) => {
        answer = resolve;
      });
    },
    /** @param {Notice} notice */
    notice(notice) {
      choose({ choice: "discard" });
      const action = notice.action;
      show("notice", notice.text, action ? [button(action.title, "", () => run(action))] : []);
    },
    /** Hide the bar; a waiting preview is discarded. */
    hide() {
      choose({ choice: "discard" });
      bar.hidden = true;
      bar.removeAttribute("data-mode");
    },
  };
}

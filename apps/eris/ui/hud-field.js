// The field on Eris's island (`hud.js`): a line to her is typed where the person is, and the desk
// stays where it is. The pointer alone brings no field (ADR 0968): the Type button beside
// Listening's, with the keys of her shortcut on it, brings it out as that shortcut and the tray's
// Talk to Eris do. It stays out until the island goes back up, and it stands under her answer to a
// line typed here, for the next one. The island's window holds no keys by itself, so the button and
// a press on the field ask the shell for them (`hud_type`), and Escape gives them back to the app
// in front. Enter hands the line over (`hud_say`), and the shell gives the keys back with it; an
// Enter that only ends a letter being composed sends nothing. What was typed and not sent stays in
// the field.

/**
 * @typedef {(cmd: string, args?: Record<string, unknown>) => void} Send
 * @typedef {(id: string, params?: Record<string, string | number>) => string} Say
 * @typedef {{ foot: HTMLElement, ear: HTMLElement, row: HTMLElement, field: HTMLInputElement, write: HTMLElement, word: HTMLElement, keys: HTMLElement }} Parts
 */

/**
 * The parts of the island's foot, as its page has them.
 * @param {(id: string) => HTMLElement} pick
 * @returns {Parts}
 */
export const footOf = (pick) => ({
  foot: pick("hud-foot"),
  ear: pick("hud-ear-line"),
  row: pick("hud-talk"),
  field: /** @type {HTMLInputElement} */ (pick("hud-field")),
  write: pick("hud-write"),
  word: pick("hud-write-word"),
  keys: pick("hud-keys"),
});

/**
 * @param {HTMLElement} root the island, where Escape gives the keys back
 * @param {Parts} parts
 * @param {Send} send
 * @param {() => void} sent the line went to her
 */
export function talkField(root, parts, send, sent) {
  const { foot, ear, row, field, write, word, keys } = parts;
  let typing = false;
  /** The field is out: from when it took the keys until the island goes back up. */
  let out = false;
  field.addEventListener("pointerdown", () => {
    if (!typing) send("hud_type", { on: true });
  });
  // As the shortcut does: the field takes the keys, or gives them back when it had them.
  write.addEventListener("click", () => send("hud_type", { on: !typing }));
  root.addEventListener("keydown", (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      send("hud_type", { on: false });
    } else if (event.key === "Enter" && event.target === field) {
      event.preventDefault();
      const text = field.value.trim();
      if (!text) return;
      field.value = "";
      sent();
      send("hud_say", { text });
    }
  });
  return {
    get typing() {
      return typing;
    },
    /** The shell took the keys for the field, or gave them back; `draw` brings it out first, since
     *  what is hidden takes no focus. */
    type(/** @type {boolean} */ on, draw = () => {}) {
      typing = on;
      out ||= on;
      if (!on) field.blur();
      draw();
      if (on) field.focus();
    },
    /** The island goes back up, and comes down again without the field. */
    up() {
      out = false;
    },
    /**
     * The way to type, where the island `takes` a line: the button alone, or the field while it is
     * out and under her `answer` to a line typed here. A field being typed in never goes. Drawn
     * once the sentence beside it is (`drawEar`): the foot goes with the last of the two.
     * @param {{ takes: boolean, answer: boolean, keys: unknown }} now
     * @param {Say} t
     */
    draw({ takes, answer, keys: held }, t) {
      row.hidden = !(takes || typing);
      const shown = !row.hidden && (typing || out || answer);
      field.hidden = !shown;
      foot.hidden = row.hidden && ear.hidden;
      foot.toggleAttribute("data-field", shown);
      field.placeholder = t("hud.talk");
      field.setAttribute("aria-label", t("hud.talk"));
      const key = typeof held === "string" ? held.trim().slice(0, 24) : "";
      keys.textContent = key;
      keys.hidden = !key;
      word.textContent = t("hud.write");
      word.hidden = shown;
      write.hidden = shown && !key;
      write.title = t("hud.talk");
      write.setAttribute("aria-label", t("hud.talk"));
    },
  };
}

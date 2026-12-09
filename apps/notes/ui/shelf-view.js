// The DOM around the note: the shelf (a filter, New and the notes in ~/Notes as a hairline list), the
// note's toolbar (Rename, Delete, Preview) and the Markdown preview, a <desk-markdown> that builds
// nodes from text only. The text area itself stays view.js's.

/**
 * @typedef {import("./shelf.js").Shelved} Shelved
 * @typedef {{ open(path: string): unknown, create(): unknown, rename(name: string): unknown, remove(): unknown, filter(text: string): unknown }} ShelfActions
 */

/** Says when a note changed: "09:30" today, "Mon 14:02" this week, else the date. */
const whenFrom = (/** @type {Date} */ now, /** @type {string} */ language) => {
  const clock = new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit" });
  const weekday = new Intl.DateTimeFormat(language, { weekday: "short" });
  const date = new Intl.DateTimeFormat(language);
  const today = now.toDateString();
  return (/** @type {string | undefined} */ at) => {
    const time = Date.parse(at ?? "");
    if (!Number.isFinite(time)) return "";
    const day = new Date(time);
    if (day.toDateString() === today) return clock.format(day);
    if (now.getTime() - time < 6 * 864e5) return `${weekday.format(day)} ${clock.format(day)}`;
    return date.format(day);
  };
};

/**
 * @param {Document} doc
 * @param {ShelfActions} actions
 * @param {{ text: () => string, editor: HTMLElement }} note what the preview shows, and the text area it stands in for
 * @param {import("@endue-ai/app-sdk").AppMessages} messages the page's words, in the desk's language
 */
export function createShelfView(doc, actions, note, messages) {
  const { t } = messages;
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const list = byId("shelf-list");
  const empty = byId("shelf-empty");
  const filter = /** @type {HTMLInputElement} */ (byId("shelf-filter"));
  const tools = byId("note-tools");
  const rename = /** @type {HTMLButtonElement} */ (byId("note-rename"));
  const remove = /** @type {HTMLButtonElement} */ (byId("note-delete"));
  const preview = /** @type {HTMLButtonElement} */ (byId("note-preview"));
  const shown = /** @type {HTMLElement & { source?: string }} */ (byId("note-rendered"));
  const naming = /** @type {HTMLFormElement} */ (byId("note-naming"));
  const newName = /** @type {HTMLInputElement} */ (byId("note-new-name"));

  byId("shelf-new").addEventListener("click", () => actions.create());
  filter.addEventListener("input", () => actions.filter(filter.value));
  list.addEventListener("click", (event) => {
    const row = /** @type {HTMLElement | null} */ (
      /** @type {HTMLElement} */ (event.target).closest("[data-path]")
    );
    if (row?.dataset.path) actions.open(row.dataset.path);
  });

  let previewing = false;
  const showPreview = (/** @type {boolean} */ on) => {
    previewing = on;
    preview.setAttribute("aria-pressed", String(on));
    shown.hidden = !on || tools.hidden;
    note.editor.hidden = on || tools.hidden;
    if (on) shown.source = note.text();
  };
  preview.addEventListener("click", () => showPreview(!previewing));

  rename.addEventListener("click", () => {
    naming.hidden = false;
    newName.value = doc.getElementById("note-name")?.textContent ?? "";
    newName.focus();
    newName.select();
  });
  naming.addEventListener("submit", (event) => {
    event.preventDefault();
    naming.hidden = true;
    actions.rename(newName.value);
  });
  newName.addEventListener("keydown", (event) => {
    if (event.key === "Escape") naming.hidden = true;
  });
  remove.addEventListener("click", () => actions.remove());

  /**
   * The rows listed, by path: one that says the same stays.
   * @type {Map<string, { says: string, li: HTMLElement, row: HTMLElement }>}
   */
  let rows = new Map();
  const rowOf = (
    /** @type {string} */ path,
    /** @type {string} */ says,
    /** @type {string[]} */ [title, desc, meta],
  ) => {
    const part = (
      /** @type {string} */ className,
      /** @type {Array<string | Node>} */ ...inside
    ) => {
      const span = doc.createElement("span");
      span.className = className;
      span.append(...inside);
      return span;
    };
    const li = doc.createElement("li");
    const row = doc.createElement("button");
    row.type = "button";
    row.className = "desk-row shelf-row";
    row.dataset.path = path;
    row.append(
      part("desk-list-text", part("desk-list-title", title), part("desk-list-desc", desc)),
      part("desk-list-meta", meta),
    );
    li.append(row);
    return { says, li, row };
  };
  /** Mark the row of the note on screen. */
  const mark = (/** @type {string | undefined} */ current) => {
    for (const row of list.querySelectorAll("[aria-current]")) {
      row.removeAttribute("aria-current");
      row.removeAttribute("data-active");
    }
    const row = rows.get(current ?? "")?.row;
    row?.setAttribute("aria-current", "true");
    row?.setAttribute("data-active", "");
  };

  /** @type {Parameters<typeof api.list> | undefined} */
  let listed;
  let confirming = false;
  const api = {
    mark,
    /**
     * @param {Shelved[]} items
     * @param {string | undefined} current
     * @param {string} filtering
     */
    list(items, current, filtering) {
      listed = [items, current, filtering];
      const when = whenFrom(new Date(), messages.language());
      const before = rows;
      rows = new Map(
        items.map(({ path, name, title, modifiedAt }) => {
          const parts = [title || name, title ? name : t("shelf.untitled"), when(modifiedAt)];
          const says = parts.join("\n");
          const held = before.get(path);
          return [path, held?.says === says ? held : rowOf(path, says, parts)];
        }),
      );
      for (const [path, held] of before) if (rows.get(path) !== held) held.li.remove();
      let at = list.firstElementChild;
      for (const { li } of rows.values()) {
        if (li === at) at = li.nextElementSibling;
        else list.insertBefore(li, at);
      }
      mark(current);
      empty.hidden = items.length > 0;
      empty.textContent = t(filtering ? "shelf.noMatch" : "shelf.empty");
    },

    /** The note on screen came or went: its tools, and the preview of its text. */
    note(/** @type {boolean} */ open) {
      tools.hidden = !open;
      if (!open) naming.hidden = true;
      showPreview(previewing && open);
    },

    confirming(/** @type {boolean} */ on) {
      // Delete looks destructive from the start; the second press is the confirmation (CT-22).
      confirming = on;
      remove.textContent = t(on ? "note.confirmDelete" : "note.delete");
    },
  };
  messages.onChange(() => {
    if (listed) api.list(...listed);
    remove.textContent = t(confirming ? "note.confirmDelete" : "note.delete");
  });
  return api;
}

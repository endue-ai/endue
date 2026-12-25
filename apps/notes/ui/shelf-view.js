// The DOM around the note: the shelf (a filter, New and the notes in ~/Notes as a hairline list) and
// the note's toolbar: Find, Preview, and More, a <desk-menu> that holds Rename and Delete. Delete
// stood in the toolbar filled red, the loudest control on the page for the act to be most careful
// with; in the menu it is a word, and red shows only once it was picked, on the button that asks
// to press once more. The text itself is view.js's, and its preview preview.js's.
import { caught, showError } from "@endue-ai/ui";

/**
 * @typedef {import("./shelf.js").Shelved} Shelved
 * @typedef {{ open(path: string): unknown, create(): unknown, rename(name: string): unknown, remove(): unknown, keep?(): unknown, filter(text: string): unknown, refresh(): unknown }} ShelfActions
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
 * @param {{ note(open: boolean): void, close(): void }} preview the note's preview
 * @param {{ ready: Promise<boolean>, open(): void, asks(event: KeyboardEvent): boolean }} finding finding in the note: whether it can, its bar, and whether a key asks for it
 * @param {import("@endue-ai/app-sdk").AppMessages} messages the page's words, in the desk's language
 */
export function createShelfView(doc, actions, preview, finding, messages) {
  const { t } = messages;
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const list = byId("shelf-list");
  const empty = byId("shelf-empty");
  const failed = byId("shelf-failed");
  const filter = /** @type {HTMLInputElement} */ (byId("shelf-filter"));
  const tools = byId("note-tools");
  const find = byId("note-find");
  const more = byId("note-more");
  /** A <desk-menu>; on a DOM without the element (the unit tests' jsdom) a plain element. */
  const menu =
    /** @type {HTMLElement & { open?: boolean, show?(anchor: HTMLElement): void, close?(): void }} */ (
      byId("note-menu")
    );
  const confirm = /** @type {HTMLButtonElement} */ (byId("note-confirm"));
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

  /** Find in the text, from its preview too. */
  const openFind = () => {
    preview.close();
    finding.open();
  };
  void finding.ready.then((can) => {
    find.hidden = !can;
  });
  find.addEventListener("click", openFind);
  // From anywhere on the page: in the text, the editor takes the key itself.
  doc.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing || tools.hidden || !finding.asks(event)) return;
    event.preventDefault();
    openFind();
  });

  const rename = () => {
    naming.hidden = false;
    newName.value = doc.getElementById("note-name")?.textContent ?? "";
    newName.focus();
    newName.select();
  };
  /** Under More, its right edge on More's, inside the page. */
  const place = () => {
    const anchor = more.getBoundingClientRect();
    const width = menu.getBoundingClientRect().width;
    const left = Math.min(anchor.right - width, doc.documentElement.clientWidth - width - 4);
    menu.style.left = `${Math.max(4, left)}px`;
  };
  // A press on More while the menu is open closes it (the menu's own press outside), and the click
  // that follows must not open it again: whether it was open is read before the menu hears it.
  let toggled = false;
  doc.addEventListener(
    "pointerdown",
    (event) => {
      toggled = Boolean(menu.open) && more.contains(/** @type {Node} */ (event.target));
    },
    true,
  );
  more.addEventListener("click", () => {
    if (toggled || menu.open) {
      toggled = false;
      menu.close?.();
      return;
    }
    menu.show?.(more);
    place();
    more.setAttribute("aria-expanded", "true");
  });
  menu.addEventListener("close", () => more.setAttribute("aria-expanded", "false"));
  menu.addEventListener("desk-select", (event) => {
    const item = /** @type {CustomEvent<{ item?: HTMLElement }>} */ (event).detail?.item;
    if (item?.dataset.action === "rename") rename();
    else if (item?.dataset.action === "delete") actions.remove();
  });
  naming.addEventListener("submit", (event) => {
    event.preventDefault();
    naming.hidden = true;
    actions.rename(newName.value);
  });
  newName.addEventListener("keydown", (event) => {
    if (event.key === "Escape") naming.hidden = true;
  });
  // The press that confirms: the same act again, as the second press on Delete was (shelf.js).
  confirm.addEventListener("click", () => actions.remove());
  // Escape keeps the note: the press that confirms goes at once, with no wait for its time.
  confirm.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    actions.keep?.();
  });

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
  /** Why the notes could not be read. @type {unknown} */
  let failure;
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
      empty.hidden = items.length > 0 || failure !== undefined;
      empty.textContent = t(filtering ? "shelf.noMatch" : "shelf.empty");
    },

    /** The notes could not be read (or can again): said over the ones it listed before. */
    failed(/** @type {unknown} */ error) {
      failure = error;
      const said = error === undefined ? null : caught(error, t("shelf.failed"));
      showError(failed, said && { ...said, look: "compact", retry: () => actions.refresh() });
      if (error !== undefined) empty.hidden = true;
    },

    /** The note on screen came or went: its tools, and the preview of its text. */
    note(/** @type {boolean} */ open) {
      tools.hidden = !open;
      if (!open) {
        naming.hidden = true;
        menu.close?.();
      }
      preview.note(open);
    },

    confirming(/** @type {boolean} */ on) {
      // Delete was picked in the menu: the press that confirms shows, red, and holds the keys. It
      // goes after its time or once pressed (CT-22), and the keys go back to More.
      const held = on || doc.activeElement === confirm;
      confirm.hidden = !on;
      if (held) (on ? confirm : more).focus();
    },
  };
  messages.onChange(() => {
    if (listed) api.list(...listed);
    api.failed(failure);
  });
  return api;
}
